import React, { useRef, useState } from 'react';
import { FileText, Trash2, UploadCloud } from 'lucide-react';

export interface UploadFileProgress {
  status: 'pending' | 'uploading' | 'success' | 'error';
  progress: number;
  message?: string;
}

interface MultiFileUploadProps {
  files: File[];
  onFilesChange: (files: File[]) => void;
  accept?: string;
  disabled?: boolean;
  progress?: Record<string, UploadFileProgress>;
  onValidationError?: (message: string) => void;
  helperText?: string;
}

export function getUploadFileKey(file: File): string {
  return `${file.name}:${file.size}:${file.lastModified}`;
}

const ACCEPTED_EXTENSIONS = ['.pdf', '.txt', '.md', '.json', '.csv', '.png', '.jpg', '.jpeg', '.webp'];
const MAX_FILE_SIZE_BYTES = 25 * 1024 * 1024;
const ACCEPT = ACCEPTED_EXTENSIONS.join(',');

function validateFile(file: File, acceptedExtensions: string[]): string | null {
  const extension = file.name.slice(file.name.lastIndexOf('.')).toLowerCase();
  if (!acceptedExtensions.includes(extension)) {
    return 'Choose a PDF, text, Markdown, CSV, JSON, or supported image file.';
  }
  if (file.size === 0) return 'This file is empty.';
  if (file.size > MAX_FILE_SIZE_BYTES) return 'Files must be 25 MB or smaller.';
  return null;
}

function formatFileSize(size: number): string {
  if (size < 1024 * 1024) return `${Math.max(1, Math.ceil(size / 1024))} KB`;
  return `${(size / (1024 * 1024)).toFixed(1)} MB`;
}

export const MultiFileUpload: React.FC<MultiFileUploadProps> = ({
  files,
  onFilesChange,
  accept = ACCEPT,
  disabled = false,
  progress = {},
  onValidationError,
  helperText = 'PDF, text, Markdown, CSV, JSON, or image files · up to 25 MB each',
}) => {
  const inputRef = useRef<HTMLInputElement>(null);
  const [isDragging, setIsDragging] = useState(false);

  const addFiles = (incoming: File[]) => {
    const acceptedExtensions = accept
      .split(',')
      .map((extension) => extension.trim().toLowerCase())
      .filter((extension) => extension.startsWith('.'));
    const errors: string[] = [];
    const accepted = incoming.filter((file) => {
      const error = validateFile(file, acceptedExtensions.length ? acceptedExtensions : ACCEPTED_EXTENSIONS);
      if (error) errors.push(`${file.name}: ${error}`);
      return !error;
    });
    const currentKeys = new Set(files.map(getUploadFileKey));
    const uniqueFiles = accepted.filter((file) => {
      const key = getUploadFileKey(file);
      if (currentKeys.has(key)) return false;
      currentKeys.add(key);
      return true;
    });
    if (errors.length > 0) onValidationError?.(errors.join(' '));
    if (uniqueFiles.length > 0) onFilesChange([...files, ...uniqueFiles]);
  };

  const handleDrop = (event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setIsDragging(false);
    if (!disabled) addFiles(Array.from(event.dataTransfer.files));
  };

  return (
    <div>
      <div
        onDragOver={(event) => {
          event.preventDefault();
          if (!disabled) setIsDragging(true);
        }}
        onDragLeave={() => setIsDragging(false)}
        onDrop={handleDrop}
        className={`rounded-2xl border-2 border-dashed p-6 text-center transition-colors ${
          isDragging ? 'border-brand-ink bg-sky-50' : 'border-slate-300 bg-slate-50'
        } ${disabled ? 'opacity-60' : ''}`}
      >
        <UploadCloud className="mx-auto h-8 w-8 text-brand-ink" aria-hidden="true" />
        <p className="mt-2 text-sm font-semibold text-slate-800">Drop files here, or browse to choose them</p>
        <p className="mt-1 text-xs text-slate-600">
          {helperText}
        </p>
        <input
          ref={inputRef}
          type="file"
          accept={accept}
          multiple
          disabled={disabled}
          onChange={(event) => {
            addFiles(Array.from(event.target.files || []));
            event.target.value = '';
          }}
          className="sr-only"
        />
        <button
          type="button"
          disabled={disabled}
          onClick={() => inputRef.current?.click()}
          className="btn-secondary mt-4"
        >
          Browse files
        </button>
      </div>

      {files.length > 0 && (
        <ul className="mt-3 space-y-2" aria-label="Selected files">
          {files.map((file) => {
            const fileProgress = progress[getUploadFileKey(file)];
            const isComplete = fileProgress?.status === 'success';
            const isError = fileProgress?.status === 'error';
            return (
              <li
                key={getUploadFileKey(file)}
                className="rounded-xl border border-slate-200 bg-white p-3"
              >
                <div className="flex items-start gap-3">
                  <FileText className="mt-0.5 h-4 w-4 shrink-0 text-brand-ink" aria-hidden="true" />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="break-all text-sm font-semibold text-slate-800">{file.name}</span>
                      <span className="text-xs text-slate-600">{formatFileSize(file.size)}</span>
                    </div>
                    {fileProgress && (
                      <>
                        <div
                          className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-100"
                          role="progressbar"
                          aria-label={`${file.name} upload progress`}
                          aria-valuemin={0}
                          aria-valuemax={100}
                          aria-valuenow={fileProgress.progress}
                        >
                          <div
                            className={`h-full rounded-full transition-all ${
                              isError ? 'bg-rose-600' : isComplete ? 'bg-emerald-600' : 'bg-brand-accent'
                            }`}
                            style={{ width: `${fileProgress.progress}%` }}
                          />
                        </div>
                        <p
                          className={`mt-1 text-xs ${
                            isError ? 'text-rose-700' : isComplete ? 'text-emerald-700' : 'text-slate-600'
                          }`}
                          role={isError ? 'alert' : undefined}
                        >
                          {fileProgress.message ||
                            (isComplete ? 'Uploaded' : isError ? 'Upload failed' : `${fileProgress.progress}%`)}
                        </p>
                      </>
                    )}
                  </div>
                  {!disabled && (
                    <button
                      type="button"
                      onClick={() =>
                        onFilesChange(files.filter((item) => getUploadFileKey(item) !== getUploadFileKey(file)))
                      }
                      className="rounded-lg p-1.5 text-slate-500 hover:bg-rose-50 hover:text-rose-700"
                      aria-label={`Remove ${file.name}`}
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
};
