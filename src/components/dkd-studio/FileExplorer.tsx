import React, { useMemo, useRef, useState } from 'react';
import JSZip from 'jszip';
import {
  FilePlus,
  Folder,
  FolderOpen,
  Search,
  Trash2,
  Edit3,
  Download,
  Upload,
  ChevronRight,
  ChevronDown,
  FileCode2,
  FileText,
  FileJson,
  Check,
  X,
} from 'lucide-react';

interface FileExplorerProps {
  projectName: string;
  files: Record<string, string>;
  activeFile: string;
  onSelectFile: (path: string) => void;
  onCreateFile: (path: string, initialContent?: string) => void;
  onRenameFile: (oldPath: string, newPath: string) => void;
  onDeleteFile: (path: string) => void;
}

interface TreeNode {
  name: string;
  path: string;
  type: 'folder' | 'file';
  children?: TreeNode[];
}

function buildTree(paths: string[]): TreeNode[] {
  const root: TreeNode[] = [];
  for (const rawPath of paths.sort()) {
    const parts = rawPath.split('/').filter(Boolean);
    let current = root;
    let acc = '';
    parts.forEach((part, idx) => {
      acc = acc ? `${acc}/${part}` : part;
      const isFile = idx === parts.length - 1;
      let node = current.find((n) => n.name === part && n.type === (isFile ? 'file' : 'folder'));
      if (!node) {
        node = {
          name: part,
          path: acc,
          type: isFile ? 'file' : 'folder',
          ...(isFile ? {} : { children: [] }),
        };
        current.push(node);
      }
      if (!isFile && node.children) current = node.children;
    });
  }
  const sortNodes = (nodes: TreeNode[]): TreeNode[] =>
    nodes
      .sort((a, b) => (a.type !== b.type ? (a.type === 'folder' ? -1 : 1) : a.name.localeCompare(b.name)))
      .map((n) => (n.children ? { ...n, children: sortNodes(n.children) } : n));
  return sortNodes(root);
}

function renderFileIcon(name: string) {
  const lower = name.toLowerCase();
  if (lower.endsWith('.json')) return <FileJson className="w-3.5 h-3.5 text-amber-500 shrink-0" />;
  if (lower.endsWith('.md') || lower.endsWith('.txt')) return <FileText className="w-3.5 h-3.5 text-slate-400 shrink-0" />;
  if (lower.endsWith('.tsx') || lower.endsWith('.jsx') || lower.endsWith('.ts')) return <FileCode2 className="w-3.5 h-3.5 text-blue-500 shrink-0" />;
  if (lower.endsWith('.py')) return <FileCode2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />;
  if (lower.endsWith('.html')) return <FileCode2 className="w-3.5 h-3.5 text-indigo-500 shrink-0" />;
  return <FileCode2 className="w-3.5 h-3.5 text-slate-400 shrink-0" />;
}

export const FileExplorer: React.FC<FileExplorerProps> = ({
  projectName,
  files,
  activeFile,
  onSelectFile,
  onCreateFile,
  onRenameFile,
  onDeleteFile,
}) => {
  const [search, setSearch] = useState('');
  const [expandedFolders, setExpandedFolders] = useState<Record<string, boolean>>({ src: true, 'src/components': true });
  const [creatingFile, setCreatingFile] = useState(false);
  const [newFilePath, setNewFilePath] = useState('');
  const [renamingPath, setRenamingPath] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const uploadInputRef = useRef<HTMLInputElement>(null);

  const filteredPaths = useMemo(() => {
    const q = search.trim().toLowerCase();
    const keys = Object.keys(files);
    return q ? keys.filter((k) => k.toLowerCase().includes(q)) : keys;
  }, [files, search]);

  const tree = useMemo(() => buildTree(filteredPaths), [filteredPaths]);

  const handleConfirmCreate = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = newFilePath.replace(/^\/+/, '').replace(/\.\./g, '').trim();
    if (!clean) return;
    onCreateFile(clean, '');
    setNewFilePath('');
    setCreatingFile(false);
  };

  const handleConfirmRename = (oldPath: string) => {
    const clean = renameValue.replace(/^\/+/, '').replace(/\.\./g, '').trim();
    if (clean && clean !== oldPath) onRenameFile(oldPath, clean);
    setRenamingPath(null);
    setRenameValue('');
  };

  const handleExportZip = async () => {
    const zip = new JSZip();
    for (const [path, content] of Object.entries(files)) zip.file(path, content);
    const blob = await zip.generateAsync({ type: 'blob' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${(projectName || 'dkd-studio').replace(/[^a-zA-Z0-9_-]/g, '_')}.zip`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const handleUploadFiles = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const list = e.target.files;
    if (!list || list.length === 0) return;
    for (const file of Array.from(list)) {
      if (file.size > 400_000) continue;
      try {
        const text = await file.text();
        onCreateFile(file.name, text);
      } catch {}
    }
    e.target.value = '';
  };

  const renderNodes = (nodes: TreeNode[], depth = 0) =>
    nodes.map((node) => {
      if (node.type === 'folder') {
        const isOpen = expandedFolders[node.path] !== false;
        return (
          <div key={node.path}>
            <button
              type="button"
              onClick={() => setExpandedFolders((p) => ({ ...p, [node.path]: p[node.path] === false }))}
              style={{ paddingLeft: `${8 + depth * 14}px` }}
              className="w-full flex items-center gap-1.5 py-1.5 pr-2 text-xs text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/60 rounded cursor-pointer text-left"
            >
              {isOpen ? <ChevronDown className="w-3.5 h-3.5 text-slate-400" /> : <ChevronRight className="w-3.5 h-3.5 text-slate-400" />}
              {isOpen ? <FolderOpen className="w-3.5 h-3.5 text-slate-500 shrink-0" /> : <Folder className="w-3.5 h-3.5 text-slate-500 shrink-0" />}
              <span className="truncate font-medium">{node.name}</span>
            </button>
            {isOpen && node.children && <div>{renderNodes(node.children, depth + 1)}</div>}
          </div>
        );
      }

      const isActive = node.path === activeFile;
      const isRenaming = renamingPath === node.path;

      return (
        <div
          key={node.path}
          style={{ paddingLeft: `${22 + depth * 14}px` }}
          className={`group flex items-center justify-between gap-1 py-1.5 pr-2 rounded text-xs cursor-pointer transition-colors ${
            isActive
              ? 'bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 font-semibold'
              : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/60'
          }`}
          onClick={() => !isRenaming && onSelectFile(node.path)}
        >
          {isRenaming ? (
            <div className="flex items-center gap-1 flex-1 min-w-0" onClick={(e) => e.stopPropagation()}>
              <input
                value={renameValue}
                onChange={(e) => setRenameValue(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleConfirmRename(node.path);
                  if (e.key === 'Escape') setRenamingPath(null);
                }}
                autoFocus
                className="flex-1 min-w-0 bg-white dark:bg-slate-900 border border-indigo-500 rounded px-1.5 py-0.5 text-xs focus:outline-none"
              />
              <button type="button" onClick={() => handleConfirmRename(node.path)} className="p-0.5 text-emerald-600">
                <Check className="w-3.5 h-3.5" />
              </button>
              <button type="button" onClick={() => setRenamingPath(null)} className="p-0.5 text-slate-400">
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          ) : (
            <>
              <div className="flex items-center gap-1.5 min-w-0 flex-1">
                {renderFileIcon(node.name)}
                <span className="truncate font-mono">{node.name}</span>
              </div>
              <div className="hidden group-hover:flex items-center gap-0.5 shrink-0">
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setRenamingPath(node.path);
                    setRenameValue(node.path);
                  }}
                  className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-white rounded"
                  title="Renommer"
                >
                  <Edit3 className="w-3 h-3" />
                </button>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onDeleteFile(node.path);
                  }}
                  className="p-1 text-slate-400 hover:text-rose-500 rounded"
                  title="Supprimer"
                >
                  <Trash2 className="w-3 h-3" />
                </button>
              </div>
            </>
          )}
        </div>
      );
    });

  return (
    <div className="flex flex-col h-full w-full min-h-0 bg-white dark:bg-[#0f1420] text-slate-800 dark:text-slate-200">
      <div className="px-3 py-2 border-b border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-[#131927] flex items-center justify-between gap-2 shrink-0">
        <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
          Fichiers ({Object.keys(files).length})
        </span>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setCreatingFile((v) => !v)}
            className="p-1.5 rounded text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white hover:bg-slate-200/70 dark:hover:bg-slate-800 cursor-pointer"
            title="Nouveau fichier"
          >
            <FilePlus className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => uploadInputRef.current?.click()}
            className="p-1.5 rounded text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white hover:bg-slate-200/70 dark:hover:bg-slate-800 cursor-pointer"
            title="Importer"
          >
            <Upload className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={handleExportZip}
            className="p-1.5 rounded text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white hover:bg-slate-200/70 dark:hover:bg-slate-800 cursor-pointer"
            title="Télécharger en ZIP"
          >
            <Download className="w-3.5 h-3.5" />
          </button>
          <input ref={uploadInputRef} type="file" multiple className="hidden" onChange={handleUploadFiles} />
        </div>
      </div>

      <div className="px-2.5 py-2 border-b border-slate-200 dark:border-slate-800 shrink-0">
        <div className="relative">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filtrer..."
            className="w-full rounded-md bg-slate-50 dark:bg-[#171e2e] border border-slate-300 dark:border-slate-700 pl-8 pr-2.5 py-1 text-xs focus:border-indigo-500 focus:outline-none"
          />
        </div>

        {creatingFile && (
          <form onSubmit={handleConfirmCreate} className="mt-2 flex items-center gap-1">
            <input
              value={newFilePath}
              onChange={(e) => setNewFilePath(e.target.value)}
              placeholder="ex: src/Header.tsx ou main.py"
              autoFocus
              className="flex-1 min-w-0 rounded-md bg-white dark:bg-[#171e2e] border border-indigo-500 px-2 py-1 text-xs focus:outline-none"
            />
            <button
              type="submit"
              className="px-2.5 py-1 rounded-md bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold cursor-pointer"
            >
              Créer
            </button>
          </form>
        )}
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto p-1.5 space-y-0.5">
        {tree.length > 0 ? (
          renderNodes(tree)
        ) : (
          <p className="text-center text-xs text-slate-400 py-6">Aucun fichier.</p>
        )}
      </div>
    </div>
  );
};
