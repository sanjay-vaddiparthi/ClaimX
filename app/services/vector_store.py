"""ChromaDB vector store backed by Jina AI Embeddings (jina-embeddings-v3)."""

from __future__ import annotations

import hashlib
import logging
from typing import Any

import chromadb
import httpx
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.models.db_models import ClinicalGuideline, PolicyTemplate

logger = logging.getLogger(__name__)
settings = get_settings()

CLAIM_DOCS_COLLECTION = "claim_documents_index"
KNOWLEDGE_BASE_COLLECTION = "policy_knowledge_base"
CLAIM_PRECEDENTS_COLLECTION = "claim_precedents_index"
FALLBACK_EMBED_DIM = 1024


def _deterministic_hash_embedding(text: str, dim: int = FALLBACK_EMBED_DIM) -> list[float]:
    """Deterministic unit-norm fallback vector used only if Jina API is unreachable."""
    vec = [0.0] * dim
    tokens = text.lower().split() or ["empty"]
    for tok in tokens:
        digest = hashlib.sha256(tok.encode("utf-8")).digest()
        idx = int.from_bytes(digest[:4], "big") % dim
        sign = 1.0 if digest[4] % 2 == 0 else -1.0
        vec[idx] += sign
    norm = sum(v * v for v in vec) ** 0.5 or 1.0
    return [v / norm for v in vec]


class JinaEmbedder:
    """Client for Jina Embeddings REST API (jina-embeddings-v3)."""

    def __init__(self) -> None:
        self.api_key = settings.JINA_API_KEY.strip()
        self.api_url = settings.JINA_API_URL.strip()
        self.model = settings.jina_model_name

    @property
    def is_configured(self) -> bool:
        return bool(self.api_key)

    def embed_texts(
        self,
        texts: list[str],
        task: str = "retrieval.passage",
        batch_size: int = 32,
    ) -> tuple[list[list[float]], bool, str | None]:
        """Generate embeddings via Jina API; falls back deterministically if API is unavailable."""
        if not texts:
            return [], True, None
        if not self.is_configured:
            return [_deterministic_hash_embedding(t) for t in texts], False, "JINA_API_KEY not configured"

        all_embeddings: list[list[float]] = []
        headers = {
            "Authorization": f"Bearer {self.api_key}",
            "Content-Type": "application/json",
        }
        try:
            with httpx.Client(timeout=30.0) as client:
                for start in range(0, len(texts), batch_size):
                    batch = [t[:8000] if t else " " for t in texts[start : start + batch_size]]
                    resp = client.post(
                        self.api_url,
                        headers=headers,
                        json={
                            "model": self.model,
                            "task": task,
                            "input": batch,
                        },
                    )
                    resp.raise_for_status()
                    payload = resp.json()
                    data = sorted(payload.get("data", []), key=lambda item: item.get("index", 0))
                    if len(data) != len(batch):
                        raise ValueError("Jina returned unexpected embedding count")
                    all_embeddings.extend([item["embedding"] for item in data])
            return all_embeddings, True, None
        except Exception as exc:
            logger.warning("Jina embedding API error (%s); using deterministic fallback vectors.", exc)
            return [_deterministic_hash_embedding(t) for t in texts], False, str(exc)


class VectorStoreService:
    """Persistent ChromaDB manager for claim documents and policy/clinical knowledge base."""

    def __init__(self) -> None:
        self.persist_dir = settings.CHROMA_PERSIST_DIR
        self.embedder = JinaEmbedder()
        self._client: chromadb.PersistentClient | None = None

    def _get_client(self) -> chromadb.PersistentClient:
        if self._client is None:
            self._client = chromadb.PersistentClient(path=self.persist_dir)
        return self._client

    def _get_collection(self, name: str):
        client = self._get_client()
        return client.get_or_create_collection(
            name=name,
            metadata={"hnsw:space": "cosine", "embedding_model": self.embedder.model},
        )

    def upsert_chunks(
        self,
        collection_name: str,
        ids: list[str],
        texts: list[str],
        metadatas: list[dict[str, Any]],
    ) -> tuple[int, bool, str | None]:
        """Embed texts using Jina (retrieval.passage) and upsert into ChromaDB."""
        if not texts:
            return 0, True, None

        embeddings, used_jina, err = self.embedder.embed_texts(texts, task="retrieval.passage")
        col = self._get_collection(collection_name)

        # ChromaDB metadata values must be str, int, float, or bool
        clean_metas: list[dict[str, Any]] = []
        for meta in metadatas:
            clean = {}
            for k, v in meta.items():
                if v is None:
                    continue
                if isinstance(v, (str, int, float, bool)):
                    clean[k] = v
                else:
                    clean[k] = str(v)
            clean_metas.append(clean)

        col.upsert(
            ids=ids,
            documents=texts,
            embeddings=embeddings,
            metadatas=clean_metas,
        )
        return len(ids), used_jina, err

    def delete_by_document(self, document_id: str) -> None:
        """Delete all indexed chunks belonging to a specific ClaimDocument."""
        try:
            col = self._get_collection(CLAIM_DOCS_COLLECTION)
            col.delete(where={"document_id": document_id})
        except Exception as exc:
            logger.warning("ChromaDB delete_by_document warning: %s", exc)

    def delete_by_claim(self, claim_id: str) -> None:
        """Delete all indexed chunks belonging to a Claim."""
        try:
            col = self._get_collection(CLAIM_DOCS_COLLECTION)
            col.delete(where={"claim_id": claim_id})
        except Exception as exc:
            logger.warning("ChromaDB delete_by_claim warning: %s", exc)

    def search(
        self,
        query: str,
        collection: str = "all",
        claim_id: str | None = None,
        doc_type: str | None = None,
        top_k: int = 5,
    ) -> tuple[list[dict[str, Any]], bool, str | None]:
        """Semantic search across ChromaDB collections using Jina retrieval.query embeddings."""
        query_vecs, used_jina, err = self.embedder.embed_texts([query], task="retrieval.query")
        if not query_vecs:
            return [], used_jina, err
        q_vec = query_vecs[0]

        targets: list[str] = []
        if collection == "claims":
            targets = [CLAIM_DOCS_COLLECTION]
        elif collection == "knowledge_base":
            targets = [KNOWLEDGE_BASE_COLLECTION]
        else:
            targets = [CLAIM_DOCS_COLLECTION, KNOWLEDGE_BASE_COLLECTION]

        hits: list[dict[str, Any]] = []
        for col_name in targets:
            try:
                col = self._get_collection(col_name)
                count = col.count()
                if count == 0:
                    continue

                where_filter: dict[str, Any] | None = None
                if col_name == CLAIM_DOCS_COLLECTION:
                    clauses = []
                    if claim_id:
                        clauses.append({"claim_id": claim_id})
                    if doc_type:
                        clauses.append({"doc_type": doc_type.upper()})
                    if len(clauses) == 1:
                        where_filter = clauses[0]
                    elif len(clauses) > 1:
                        where_filter = {"$and": clauses}

                n_results = min(top_k, count)
                res = col.query(
                    query_embeddings=[q_vec],
                    n_results=n_results,
                    where=where_filter,
                    include=["documents", "metadatas", "distances"],
                )
                ids_list = (res.get("ids") or [[]])[0]
                docs_list = (res.get("documents") or [[]])[0]
                metas_list = (res.get("metadatas") or [[]])[0]
                dists_list = (res.get("distances") or [[]])[0]

                for cid, doc_txt, meta, dist in zip(ids_list, docs_list, metas_list, dists_list):
                    sim = round(max(0.0, 1.0 - float(dist)), 4)
                    hits.append({
                        "chunk_id": cid,
                        "collection": col_name,
                        "similarity_score": sim,
                        "text": doc_txt,
                        "metadata": meta or {},
                    })
            except Exception as exc:
                logger.warning("ChromaDB search warning on %s: %s", col_name, exc)

        hits.sort(key=lambda h: h["similarity_score"], reverse=True)
        return hits[:top_k], used_jina, err

    def seed_knowledge_base_from_db(self, db: Session) -> int:
        """Idempotently populate ChromaDB policy_knowledge_base from PostgreSQL policies & guidelines."""
        col = self._get_collection(KNOWLEDGE_BASE_COLLECTION)
        if col.count() > 0:
            return col.count()

        ids: list[str] = []
        texts: list[str] = []
        metas: list[dict[str, Any]] = []

        policies = db.query(PolicyTemplate).all()
        for pol in policies:
            for clause_id, clause_obj in (pol.clauses or {}).items():
                cid = f"policy::{pol.policy_number}::{clause_id}"
                title = clause_obj.get("title", clause_id)
                body = clause_obj.get("text", "")
                ids.append(cid)
                texts.append(
                    f"[Policy Clause {clause_id}] {pol.insurer_name} - {pol.plan_name} ({pol.policy_number}): "
                    f"{title}. {body}"
                )
                metas.append({
                    "category": "POLICY_CLAUSE",
                    "policy_number": pol.policy_number,
                    "insurer_name": pol.insurer_name,
                    "clause_id": clause_id,
                    "title": title,
                    "format_type": "structured",
                })
            for idx, excl in enumerate(pol.exclusions or []):
                cid = f"policy_excl::{pol.policy_number}::{idx}"
                ids.append(cid)
                texts.append(
                    f"[Policy Exclusion {excl.get('clause_id', 'EXCL')}] {pol.policy_number}: "
                    f"{excl.get('title', '')} - {excl.get('description', '')}"
                )
                metas.append({
                    "category": "POLICY_EXCLUSION",
                    "policy_number": pol.policy_number,
                    "clause_id": excl.get("clause_id", "EXCL"),
                    "format_type": "structured",
                })

        guidelines = db.query(ClinicalGuideline).all()
        for g in guidelines:
            cid = f"guideline::{g.condition_code}"
            ids.append(cid)
            texts.append(
                f"[Clinical Guideline {g.guideline_clause}] {g.condition_name} (ICD {g.condition_code}) - "
                f"{g.guideline_source}. Expected LOS: {g.expected_los_min_days}-{g.expected_los_max_days} days "
                f"(typical {g.expected_los_typical_days}, max ICU {g.max_icu_days}). "
                f"Necessity criteria: {'; '.join(g.inpatient_necessity_criteria or [])}. "
                f"Required evidence: {', '.join(g.required_evidence or [])}. {g.notes}"
            )
            metas.append({
                "category": "CLINICAL_GUIDELINE",
                "condition_code": g.condition_code,
                "guideline_clause": g.guideline_clause,
                "guideline_source": g.guideline_source,
                "format_type": "structured",
            })

        if ids:
            count, _, _ = self.upsert_chunks(KNOWLEDGE_BASE_COLLECTION, ids, texts, metas)
            return count
        return 0

    def get_stats(self) -> dict[str, Any]:
        """Return live ChromaDB collection stats and Jina configuration status."""
        try:
            claim_col = self._get_collection(CLAIM_DOCS_COLLECTION)
            kb_col = self._get_collection(KNOWLEDGE_BASE_COLLECTION)
            return {
                "connected": True,
                "persist_dir": self.persist_dir,
                "jina_configured": self.embedder.is_configured,
                "embedding_model": self.embedder.model,
                "claim_documents_chunks": claim_col.count(),
                "knowledge_base_chunks": kb_col.count(),
                "error": None,
            }
        except Exception as exc:
            return {
                "connected": False,
                "persist_dir": self.persist_dir,
                "jina_configured": self.embedder.is_configured,
                "embedding_model": self.embedder.model,
                "claim_documents_chunks": 0,
                "knowledge_base_chunks": 0,
                "error": str(exc),
            }


vector_store = VectorStoreService()
