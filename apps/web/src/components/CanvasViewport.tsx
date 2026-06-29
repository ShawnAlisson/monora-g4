import type { RefObject, ReactNode } from "react";

export type CanvasViewMode = "desktop" | "devices";

type CanvasViewportProps = {
  mode: CanvasViewMode;
  previewUrl: string | null;
  previewStepId: number;
  iframeRef: RefObject<HTMLIFrameElement | null>;
  overlay?: ReactNode;
};

function PreviewFrame({
  src,
  previewStepId,
  iframeRef,
  className,
  title,
}: {
  src: string;
  previewStepId: number;
  iframeRef: RefObject<HTMLIFrameElement | null>;
  className?: string;
  title: string;
}) {
  return (
    <iframe
      ref={iframeRef}
      key={src}
      title={title}
      src={src}
      className={className}
      sandbox="allow-scripts allow-same-origin allow-forms allow-popups"
    />
  );
}

export function CanvasViewport({ mode, previewUrl, previewStepId, iframeRef, overlay }: CanvasViewportProps) {
  if (!previewUrl) return null;

  if (mode === "desktop") {
    return (
      <div className="canvas-viewport canvas-viewport--desktop">
        {overlay}
        <PreviewFrame
          src={previewUrl}
          previewStepId={previewStepId}
          iframeRef={iframeRef}
          className="preview-frame"
          title="App preview"
        />
      </div>
    );
  }

  return (
    <div className="canvas-viewport canvas-viewport--devices">
      {overlay}
      <div className="device-stage">
        <div className="device-frame device-frame--tablet">
          <div className="device-chrome">Tablet</div>
          <PreviewFrame
            src={previewUrl}
            previewStepId={previewStepId}
            iframeRef={{ current: null }}
            className="preview-frame device-preview"
            title="Tablet preview"
          />
        </div>
        <div className="device-frame device-frame--mobile">
          <div className="device-chrome">Mobile</div>
          <PreviewFrame
            src={previewUrl}
            previewStepId={previewStepId}
            iframeRef={{ current: null }}
            className="preview-frame device-preview"
            title="Mobile preview"
          />
        </div>
      </div>
    </div>
  );
}
