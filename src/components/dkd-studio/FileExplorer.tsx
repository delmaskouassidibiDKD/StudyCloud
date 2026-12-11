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
      if (!isFile && node.children) {
        current = node.children;
      }
    });
  }

  const sortNodes = (nodes: TreeNode[]): TreeNode[] =>
    nodes
      .sort((a, b) => {
        if (a.type !== b.type) return a.type === 'folder' ? -1 : 1;
        return a.name.localeCompare(b.name);
      })
      .map((n) => (n.children ? { ...n, children: sortNodes(n.children) } : n));

  return sortNodes(root);
}

function renderFileIcon(name: string) {
  const lower = name.toLowerCase();
  if (lower.endsWith('.json')) return <FileJson className="w-3.5 h-3.5 text-amber-400 shrink-0" />;
  if (lower.endsWith('.md') || lower.endsWith('.txt')) return <FileText className="w-3.5 h-3.5 text-neutral-400 shrink-0" />;
  if (lower.endsWith('.tsx') || lower.endsWith('.jsx')) return <FileCode2 className="w-3.5 h-3.5 text-sky-400 shrink-0" />;
  if (lower.endsWith('.ts')) return <FileCode2 className="w-3.5 h-3.5 text-blue-400 shrink-0" />;
  if (lower.endsWith('.js')) return <FileCode2 className="w-3.5 h-3.5 text-yellow-400 shrink-0" />;
  if (lower.endsWith('.py')) return <FileCode2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />;
  if (lower.endsWith('.html')) return <FileCode2 className="w-3.5 h-3.5 text-orange-400 shrink-0" />;
  if (lower.endsWith('.css')) return <FileCode2 className="w-3.5 h-3.5 text-purple-400 shrink-0" />;
  return <FileCode2 className="w-3.5 h-3.5 text-neutral-400 shrink-0" />;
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
    if (!q) return keys;
    return keys.filter((k) => k.toLowerCase().includes(q));
  }, [files, search]);

  const tree = useMemo(() => buildTree(filteredPaths), [filteredPaths]);

  const toggleFolder = (path: string) => {
    setExpandedFolders((prev) => ({ ...prev, [path]: prev[path] === false ? true : false }));
  };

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
    if (clean && clean !== oldPath) {
      onRenameFile(oldPath, clean);
    }
    setRenamingPath(null);
    setRenameValue('');
  };

  const handleExportZip = async () => {
    const zip = new JSZip();
    for (const [path, content] of Object.entries(files)) {
      zip.file(path, content);
    }
    const blob = await zip.generateAsync({ type: 'blob' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${(projectName || 'dkd-studio-project').replace(/[^a-zA-Z0-9_-]/g, '_')}.zip`;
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
              onClick={() => toggleFolder(node.path)}
              style={{ paddingLeft: `${8 + depth * 14}px` }}
              className="w-full flex items-center gap-1.5 py-1.5 pr-2 text-xs text-neutral-300 hover:bg-white/[0.04] rounded-md cursor-pointer text-left"
            >
              {isOpen ? <ChevronDown className="w-3.5 h-3.5 text-neutral-500" /> : <ChevronRight className="w-3.5 h-3.5 text-neutral-500" />}
              {isOpen ? <FolderOpen className="w-3.5 h-3.5 text-amber-400/90 shrink-0" /> : <Folder className="w-3.5 h-3.5 text-amber-400/90 shrink-0" />}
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
          className={`group flex items-center justify-between gap-1 py-1.5 pr-2 rounded-md text-xs cursor-pointer transition-colors ${
            isActive ? 'bg-orange-500/15 text-orange-200 font-semibold' : 'text-neutral-300 hover:bg-white/[0.04]'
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
                className="flex-1 min-w-0 bg-neutral-900 border border-orange-500/60 rounded px-1.5 py-0.5 text-xs text-white focus:outline-none"
              />
              <button
                type="button"
                onClick={() => handleConfirmRename(node.path)}
                className="p-0.5 text-emerald-400 hover:bg-white/10 rounded"
              >
                <Check className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setRenamingPath(null)}
                className="p-0.5 text-neutral-400 hover:bg-white/10 rounded"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          ) : (
            <>
              <div className="flex items-center gap-1.5 min-w-0 flex-1">
                {renderFileIcon(node.name)}
                <span className="truncate">{node.name}</span>
              </div>
              <div className="hidden group-hover:flex items-center gap-0.5 shrink-0">
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setRenamingPath(node.path);
                    setRenameValue(node.path);
                  }}
                  className="p-1 text-neutral-400 hover:text-white hover:bg-white/10 rounded"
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
                  className="p-1 text-neutral-400 hover:text-rose-400 hover:bg-rose-500/10 rounded"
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
    <div className="flex flex-col h-full w-full min-h-0 bg-[#12141b] text-neutral-200">
      {/* En-tête actions fichiers */}
      <div className="px-3 py-2 border-b border-white/10 flex items-center justify-between gap-2 shrink-0">
        <span className="text-[11px] font-bold uppercase tracking-wider text-neutral-400">
          Fichiers ({Object.keys(files).length})
        </span>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setCreatingFile((v) => !v)}
            className="p-1.5 rounded-lg text-neutral-400 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
            title="Nouveau fichier (ex: src/components/Card.tsx ou main.py)"
          >
            <FilePlus className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => uploadInputRef.current?.click()}
            className="p-1.5 rounded-lg text-neutral-400 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
            title="Importer des fichiers locaux"
          >
            <Upload className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={handleExportZip}
            className="p-1.5 rounded-lg text-neutral-400 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
            title="Télécharger le projet en ZIP"
          >
            <Download className="w-3.5 h-3.5" />
          </button>
          <input
            ref={uploadInputRef}
            type="file"
            multiple
            className="hidden"
            onChange={handleUploadFiles}
          />
        </div>
      </div>

      {/* Recherche rapide */}
      <div className="px-2.5 py-2 border-b border-white/5 shrink-0">
        <div className="relative">
          <Search className="w-3.5 h-3.5 text-neutral-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filtrer les fichiers..."
            className="w-full rounded-lg bg-[#1a1d27] border border-white/10 pl-8 pr-2.5 py-1.5 text-xs text-white placeholder:text-neutral-500 focus:border-orange-500/60 focus:outline-none"
          />
        </div>

        {creatingFile && (
          <form onSubmit={handleConfirmCreate} className="mt-2 flex items-center gap-1">
            <input
              value={newFilePath}
              onChange={(e) => setNewFilePath(e.target.value)}
              placeholder="ex: src/Hero.tsx ou script.py"
              autoFocus
              className="flex-1 min-w-0 rounded-lg bg-[#0d0f15] border border-orange-500/60 px-2 py-1 text-xs text-white placeholder:text-neutral-500 focus:outline-none"
            />
            <button
              type="submit"
              className="px-2 py-1 rounded-lg bg-orange-500 hover:bg-orange-600 text-white text-xs font-semibold cursor-pointer"
            >
              Créer
            </button>
          </form>
        )}
      </div>

      {/* Arborescence */}
      <div className="flex-1 min-h-0 overflow-y-auto p-1.5 space-y-0.5">
        {tree.length > 0 ? (
          renderNodes(tree)
        ) : (
          <p className="text-center text-xs text-neutral-500 py-6">Aucun fichier correspondant.</p>
        )}
      </div>
    </div>
  );
};
