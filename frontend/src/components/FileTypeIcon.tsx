import { FileDoc, FilePdf, FileText, Image, Waveform } from "@phosphor-icons/react";

interface FileTypeIconProps {
  filename: string;
  size?: number;
  className?: string;
}

export function isImageFile(filename: string): boolean {
  return /\.(png|jpe?g|webp|heic)$/i.test(filename);
}

export function isAudioFile(filename: string): boolean {
  return /\.(mp3|m4a|wav|webm|ogg|flac)$/i.test(filename);
}

export function formatCategory(category: string): string {
  return category.replace(/_/g, " ");
}

export function FileTypeIcon({ filename, size = 16, className = "" }: FileTypeIconProps) {
  const lower = filename.toLowerCase();
  if (isImageFile(lower)) {
    return <Image size={size} weight="duotone" className={className} />;
  }
  if (isAudioFile(lower)) {
    return <Waveform size={size} weight="duotone" className={className} />;
  }
  if (lower.endsWith(".docx") || lower.endsWith(".doc")) {
    return <FileDoc size={size} weight="duotone" className={className} />;
  }
  if (lower.endsWith(".pdf")) {
    return <FilePdf size={size} weight="duotone" className={className} />;
  }
  return <FileText size={size} weight="duotone" className={className} />;
}
