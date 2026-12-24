"use client";

import {
  useRef,
  useState,
  type DragEvent,
  type ReactNode,
} from "react";
import { FileText, UploadCloud, X } from "lucide-react";

export interface FileUploadFieldProps {
  id: string;
  label: ReactNode;
  files: File[];
  onFilesChange: (files: File[]) => void;
  accept?: string;
  multiple?: boolean;
  maxFiles?: number;
  disabled?: boolean;
  required?: boolean;
  validateFile?: (file: File) => string | null;
  hint?: ReactNode;
  emptyText?: string;
  actionLabel?: string;
  compact?: boolean;
  showFileList?: boolean;
  hideLabel?: boolean;
  className?: string;
}

const formatFileSize = (bytes: number) => {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
};

export default function FileUploadField({
  id,
  label,
  files,
  onFilesChange,
  accept = "application/pdf,image/jpeg,image/png,image/webp",
  multiple = false,
  maxFiles,
  disabled = false,
  required = false,
  validateFile,
  hint = "PDF, JPEG, PNG, or WebP. Maximum 10 MB.",
  emptyText,
  actionLabel,
  compact = false,
  showFileList = true,
  hideLabel = false,
  className = "",
}: FileUploadFieldProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragActive, setDragActive] = useState(false);
  const [fieldError, setFieldError] = useState<string | null>(null);

  const handleIncoming = (incomingFiles: FileList | File[]) => {
    if (disabled) return;
    const incoming = Array.from(incomingFiles);
    if (inputRef.current) inputRef.current.value = "";
    if (incoming.length === 0) return;

    const selected = multiple ? incoming : incoming.slice(0, 1);

    if (maxFiles !== undefined && selected.length > maxFiles) {
      setFieldError(
        `Select up to ${maxFiles} file${maxFiles === 1 ? "" : "s"} at a time.`,
      );
      return;
    }

    if (validateFile) {
      for (const file of selected) {
        const error = validateFile(file);
        if (error) {
          setFieldError(error);
          return;
        }
      }
    }

    setFieldError(null);
    onFilesChange(selected);
  };

  const removeFile = (index: number) => {
    if (disabled) return;
    if (inputRef.current) inputRef.current.value = "";
    setFieldError(null);
    onFilesChange(files.filter((_, fileIndex) => fileIndex !== index));
  };

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setDragActive(false);
    if (event.dataTransfer.files?.length) {
      handleIncoming(event.dataTransfer.files);
    }
  };

  const selectedCount = files.length;
  const displayEmptyText =
    emptyText ??
    (multiple ? "No files selected yet" : "No file selected yet");
  const defaultActionLabel = multiple ? "Choose files" : "Choose file";
  const buttonLabel =
    selectedCount > 0
      ? multiple
        ? "Add files"
        : "Replace file"
      : (actionLabel ?? defaultActionLabel);

  return (
    <div className={className}>
      <label
        htmlFor={id}
        className={
          hideLabel
            ? "sr-only"
            : "block text-[10px] font-bold uppercase tracking-wider text-secondary-foreground"
        }
      >
        {label}
        {required ? (
          <span aria-hidden="true" className="ml-1 text-danger">
            *
          </span>
        ) : null}
      </label>

      <div
        onDragEnter={(event) => {
          event.preventDefault();
          if (!disabled) setDragActive(true);
        }}
        onDragOver={(event) => {
          event.preventDefault();
          if (!disabled) setDragActive(true);
        }}
        onDragLeave={() => setDragActive(false)}
        onDrop={handleDrop}
        className={[
          "rounded-2xl border border-dashed transition-colors",
          compact ? "mt-1.5 p-3" : "mt-1.5 p-4",
          disabled ? "opacity-60" : "",
          dragActive
            ? "border-primary bg-primary/5"
            : "border-border bg-secondary/30 hover:border-primary/50",
        ]
          .filter(Boolean)
          .join(" ")}
      >
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex min-w-0 items-center gap-3">
            <div
              className={`flex shrink-0 items-center justify-center rounded-xl bg-white text-primary shadow-sm ${
                compact ? "h-8 w-8" : "h-10 w-10"
              }`}
            >
              {selectedCount > 0 ? (
                <FileText className={compact ? "h-4 w-4" : "h-5 w-5"} />
              ) : (
                <UploadCloud className={compact ? "h-4 w-4" : "h-5 w-5"} />
              )}
            </div>
            <div className="min-w-0">
              <p
                className={`font-bold text-primary-foreground ${
                  compact ? "text-xs" : "text-sm"
                }`}
              >
                {selectedCount > 0
                  ? `${selectedCount} file${selectedCount === 1 ? "" : "s"} selected`
                  : displayEmptyText}
              </p>
              {hint ? (
                <p className="mt-0.5 text-[11px] leading-relaxed text-secondary-foreground">
                  {hint}
                </p>
              ) : null}
            </div>
          </div>

          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            disabled={disabled}
            className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl border border-primary bg-white px-3.5 py-2 text-xs font-bold text-primary transition hover:bg-primary hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-50"
          >
            <UploadCloud className="h-3.5 w-3.5" />
            {buttonLabel}
          </button>
        </div>

        <input
          ref={inputRef}
          id={id}
          type="file"
          accept={accept}
          multiple={multiple}
          disabled={disabled}
          aria-required={required || undefined}
          className="sr-only"
          onChange={(event) => handleIncoming(event.target.files ?? [])}
        />
      </div>

      {showFileList && selectedCount > 0 ? (
        <ul className="mt-2 space-y-1.5">
          {files.map((file, index) => (
            <li
              key={`${file.name}-${file.size}-${file.lastModified}-${index}`}
              className="flex items-center justify-between gap-2 rounded-xl border border-border bg-white px-3 py-2"
            >
              <div className="flex min-w-0 items-center gap-2">
                <FileText className="h-4 w-4 shrink-0 text-primary" />
                <div className="min-w-0">
                  <p
                    className="break-all text-xs font-semibold text-primary-foreground"
                    title={file.name}
                  >
                    Selected: {file.name}
                  </p>
                  <p className="text-[10px] text-secondary-foreground">
                    {formatFileSize(file.size)}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => removeFile(index)}
                disabled={disabled}
                aria-label={`Remove ${file.name}`}
                className="shrink-0 rounded-lg p-1.5 text-secondary-foreground transition hover:bg-danger/10 hover:text-danger disabled:opacity-50"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </li>
          ))}
        </ul>
      ) : null}

      {fieldError ? (
        <p
          role="alert"
          className="mt-2 rounded-xl border border-danger/30 bg-danger/10 px-3 py-2 text-xs font-medium text-danger"
        >
          {fieldError}
        </p>
      ) : null}
    </div>
  );
}
