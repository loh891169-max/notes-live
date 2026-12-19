import { useEffect, useRef } from 'react';
import { useEditor } from '../../state/editor';
import { deleteVisiblePage, resetZoom, zoomBy, zoomToFit } from '../../canvas/actions';
import { Icon } from '../Icon';

export function ZoomControls() {
  const zoom = useEditor((s) => s.camera.zoom);
  const objectCount = useEditor((s) => s.objects.length);
  const isA4 = useEditor((s) => s.layout !== 'infinite');
  const pageCount = useEditor((s) => s.pageCount);
  const addPage = useEditor((s) => s.addPage);
  const ref = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (ref.current) ref.current.value = String(Math.round(zoom * 100));
  }, [zoom]);

  return (
    <div className="zoom-controls">
      {isA4 && (
        <>
          <span className="object-count page-count">
            {pageCount} page{pageCount === 1 ? '' : 's'}
          </span>
          <button className="zoom-btn" onClick={addPage} aria-label="Add page" title="Add page (N)">
            <Icon name="plus" size={15} />
            <span className="add-page-label">Page</span>
          </button>
          <button
            className="zoom-btn"
            onClick={deleteVisiblePage}
            disabled={pageCount < 2}
            aria-label="Delete this page"
            title="Delete the page in view"
          >
            <Icon name="trash" size={15} />
          </button>
          <span className="zoom-sep" />
        </>
      )}
      {objectCount > 0 && (
        <>
          <span className="object-count">
            {objectCount} item{objectCount === 1 ? '' : 's'}
          </span>
          <span className="zoom-sep" />
        </>
      )}
      <button className="zoom-btn" onClick={() => zoomBy(1 / 1.2)} aria-label="Zoom out" title="Zoom out">
        <Icon name="minus" size={15} />
      </button>
      <button className="zoom-value" onClick={resetZoom} title="Reset zoom to 100%">
        {Math.round(zoom * 100)}%
      </button>
      <button className="zoom-btn" onClick={() => zoomBy(1.2)} aria-label="Zoom in" title="Zoom in">
        <Icon name="plus" size={15} />
      </button>
      <button className="zoom-btn" onClick={zoomToFit} aria-label="Zoom to fit" title="Zoom to fit content">
        <Icon name="fit" size={15} />
      </button>
    </div>
  );
}
