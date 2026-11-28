import type { ReactNode } from "react";

type DocumentViewerProps = {
  imageUrl?: string;
  alt: string;
  bbox?: number[] | null;
  zoom?: number;
  fallback?: ReactNode;
};

export function DocumentViewer({
  imageUrl,
  alt,
  bbox,
  zoom = 100,
  fallback,
}: DocumentViewerProps) {
  const hasBox = Array.isArray(bbox) && bbox.length === 4 && bbox.some((n) => n > 0);
  return (
    <div
      className="document-viewer-frame"
      style={{
        position: "relative",
        transform: `scale(${zoom / 100})`,
        transformOrigin: "top center",
      }}
    >
      {imageUrl ? (
        <img
          src={imageUrl}
          alt={alt}
          style={{ width: "100%", display: "block", borderRadius: 8 }}
        />
      ) : (
        fallback
      )}
      {hasBox && bbox && (
        <div
          aria-label="Highlighted source region"
          style={{
            position: "absolute",
            left: `${bbox[0] * 100}%`,
            top: `${bbox[1] * 100}%`,
            width: `${bbox[2] * 100}%`,
            height: `${bbox[3] * 100}%`,
            border: "2px solid #d97706",
            backgroundColor: "rgba(245, 158, 11, 0.18)",
            borderRadius: 4,
            pointerEvents: "none",
          }}
        />
      )}
    </div>
  );
}
