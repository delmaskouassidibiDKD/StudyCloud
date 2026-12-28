import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(process.cwd());
const readText = (relPath: string) => fs.readFileSync(path.join(ROOT, relPath), 'utf8');

test('Page1FilesMenuView: Espace Cloud Home and every sub-menu have strictly isolated scroll containers', () => {
  const src = readText('src/components/Page1FilesMenuView.tsx');

  // Outer root container must NEVER use overflow-y-auto and must lock overscroll
  assert.ok(src.includes('ref={pageRootRef}'), 'Page1FilesMenuView root must attach pageRootRef');
  assert.ok(
    src.includes('overflow-hidden overscroll-none text-stone-900'),
    'Page1FilesMenuView root must always be overflow-hidden overscroll-none so scroll never leaks across menus'
  );

  // Home view must have its own keyed wrapper and isolated scroll body
  assert.ok(
    src.includes('key="espace-cloud-home"'),
    'Espace Cloud Home must be mounted in its own keyed container'
  );
  assert.ok(
    src.includes('ref={homeScrollRef} className="flex-1 min-h-0 w-full overflow-y-auto overscroll-y-contain'),
    'Espace Cloud Home body must use an isolated overflow-y-auto overscroll-y-contain container'
  );

  // Scroll reset effect on active menu / subview / folder change (must appear strictly AFTER state declarations — zero TDZ!)
  const idxActiveDedicated = src.indexOf('const [activeDedicatedMenu, setActiveDedicatedMenu]');
  const idxOpened3DFolder = src.indexOf('const [opened3DFolder, setOpened3DFolder]');
  const idxCurrentSubView = src.indexOf('const [currentSubView, setCurrentSubView]');
  const idxScrollResetEffect = src.indexOf('[activeDedicatedMenu, currentSubView?.id, opened3DFolder?.id]');
  assert.ok(idxActiveDedicated > 0 && idxOpened3DFolder > 0 && idxCurrentSubView > 0, 'all 3 navigation states must exist');
  assert.ok(
    idxScrollResetEffect > idxActiveDedicated &&
      idxScrollResetEffect > idxOpened3DFolder &&
      idxScrollResetEffect > idxCurrentSubView,
    'Scroll reset useEffect must be declared strictly AFTER activeDedicatedMenu, opened3DFolder, and currentSubView (prevents TDZ ReferenceError)'
  );
  assert.ok(
    src.includes('if (pageRootRef.current) pageRootRef.current.scrollTop = 0;'),
    'Scroll reset effect must reset pageRootRef.scrollTop on navigation'
  );

  // Every dedicated menu must be keyed independently
  for (const key of [
    'dedicated-audio',
    'dedicated-documents',
    'dedicated-videos',
    'dedicated-images',
    'dedicated-trash',
    'dedicated-favorites',
    'dedicated-apps',
    'dedicated-cloud-storage',
    'dedicated-downloads',
    'dedicated-secure-folder',
  ]) {
    assert.ok(src.includes(`key="${key}"`), `Dedicated menu ${key} must have its own keyed wrapper`);
  }

  // Subview (Classeur) must have its own keyed overflow-hidden container
  assert.ok(
    src.includes("key={`subview-${currentSubView.id}-${opened3DFolder?.id || 'root'}`}"),
    'currentSubView (Classeur) must be keyed independently so scroll resets per folder/subview'
  );
});

test('Page1FilesMenuView: Classeur 3-level PDF/media expand never overlaps left sidebar at Level 1 and hides sidebar at Level 2', () => {
  const src = readText('src/components/Page1FilesMenuView.tsx');

  // Outer container reacts properly to all 3 viewerExpandLevel stages
  assert.ok(
    src.includes(": viewerExpandLevel >= 2\n          ? 'fixed inset-0 z-[60] w-screen h-screen'") ||
      src.includes(": viewerExpandLevel >= 2\r\n          ? 'fixed inset-0 z-[60] w-screen h-screen'"),
    'Level 2 must expand full screen above sidebar (z-[60])'
  );
  assert.ok(
    src.includes(": viewerExpandLevel >= 1\n            ? 'fixed top-0 bottom-[var(--sc-bottom-nav-h)] md:bottom-0 left-0 md:left-64 right-0 z-40'") ||
      src.includes(": viewerExpandLevel >= 1\r\n            ? 'fixed top-0 bottom-[var(--sc-bottom-nav-h)] md:bottom-0 left-0 md:left-64 right-0 z-40'"),
    'Level 1 must expand to top-0 while remaining strictly right of desktop sidebar (md:left-64)'
  );

  // Inner document / note / video / image readers must NEVER trigger fixed inset-0 on Level 1 (isViewerMaximized)
  assert.equal(
    src.includes('(viewerExpandLevel >= 2 || isViewerMaximized)'),
    false,
    'renderDocumentReader and renderImageViewer must NOT use isViewerMaximized to force fixed inset-0 at Level 1'
  );
  assert.equal(
    src.includes('Boolean(isViewerMaximized || viewerExpandLevel >= 2)'),
    false,
    'renderVideoPlayer must NOT use isViewerMaximized to force fixed inset-0 at Level 1'
  );
  assert.equal(
    src.includes('(isViewerMaximized || viewerExpandLevel >= 2)'),
    false,
    'renderNoteWriterPage must NOT use isViewerMaximized to force fixed inset-0 at Level 1'
  );
});

test('PDF native viewers use direct <iframe> (no <object type="application/pdf"> blocked by object-src none CSP)', () => {
  for (const rel of [
    'src/components/Page1FilesMenuView.tsx',
    'src/components/DocumentsMenuView.tsx',
    'src/components/FilesMenuView.tsx',
    'src/components/MatiereMenuView.tsx',
  ]) {
    const src = readText(rel);
    assert.equal(
      /<object\b[^>]*application\/pdf/i.test(src) || /type="application\/pdf"/.test(src),
      false,
      `${rel} must not embed PDFs via <object type="application/pdf"> under CSP object-src 'none'`
    );
  }
});

test('DkdStoreView: desktop detail & catalogue views use fixed viewport bounds so vertical scroll works on desktop and mobile', () => {
  const src = readText('src/components/DkdStoreView.tsx');
  assert.ok(
    src.includes("fixed top-[var(--sc-header-h)] bottom-[var(--sc-bottom-nav-h)] md:bottom-0 left-0 md:left-64 right-0 z-30"),
    'DkdStoreView root must use fixed viewport bounds instead of flex-1 inside md:h-auto'
  );
  assert.ok(
    src.includes("fixed top-0 bottom-[var(--sc-bottom-nav-h)] md:bottom-0 left-0 md:left-64 right-0 z-40"),
    'DkdStoreView Level 1 must stay right of desktop sidebar (md:left-64)'
  );
  assert.ok(
    src.includes('flex-1 min-h-0 h-full w-full overflow-y-auto overscroll-y-contain touch-pan-y px-2.5 sm:px-6'),
    'DkdStoreView detail page must have a bounded overflow-y-auto container'
  );
});
