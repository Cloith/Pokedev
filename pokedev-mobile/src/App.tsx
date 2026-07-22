import { useEffect, useRef, useState, useCallback } from 'react';
import { EditorState } from '@codemirror/state';
import { EditorView, keymap, lineNumbers } from '@codemirror/view';
import { defaultKeymap } from '@codemirror/commands';
import { javascript } from '@codemirror/lang-javascript';
import { oneDark } from '@codemirror/theme-one-dark';
import { CapacitorHttp } from '@capacitor/core';

const API_URL = 'http://100.96.106.122:8080/api';

interface FileItem {
  name: string;
  path: string;
  is_dir: boolean;
}

export default function App() {
  const editorRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<EditorView | null>(null);
  
  const [currentPath, setCurrentPath] = useState('/root');
  const [files, setFiles] = useState<FileItem[]>([]);
  const [activeFile, setActiveFile] = useState('');
  const [status, setStatus] = useState('Idle');

  // Fetch directory listing safely
  const fetchDirectory = useCallback(async (path: string) => {
    try {
      setStatus('Loading...');
      const response = await CapacitorHttp.get({
        url: `${API_URL}/files?path=${encodeURIComponent(path)}`
      });

      if (response.status === 200 && Array.isArray(response.data)) {
        setFiles(response.data);
        setCurrentPath(path);
        setStatus('Idle');
      } else {
        setStatus('Access denied');
      }
    } catch (err: any) {
      console.error("CAPACITOR HTTP ERROR:", err);
      setStatus('Permission denied');
    }
  }, []);

  // Fetch file content for CodeMirror
  const loadFileContent = async (filePath: string) => {
    try {
      setStatus(`Loading...`);
      const response = await CapacitorHttp.get({
        url: `${API_URL}/file/read?path=${encodeURIComponent(filePath)}`
      });
      
      const fileContent = response.data.content || response.data;
      const textToInsert = typeof fileContent === 'string' ? fileContent : JSON.stringify(fileContent, null, 2);

      if (viewRef.current) {
        viewRef.current.dispatch({
          changes: { from: 0, to: viewRef.current.state.doc.length, insert: textToInsert }
        });
      }
      setActiveFile(filePath);
      setStatus('Ready');
    } catch (err: any) {
      setStatus('Error loading file');
    }
  };

  // Save file content back to backend
  const saveFile = async () => {
    if (!viewRef.current || !activeFile) return;
    try {
      setStatus('Saving...');
      const content = viewRef.current.state.doc.toString();
      await CapacitorHttp.post({
        url: `${API_URL}/file/write`,
        headers: { 'Content-Type': 'application/json' },
        data: { path: activeFile, content }
      });
      setStatus('Saved');
    } catch (err: any) {
      setStatus('Error saving');
    }
  };

  // Initial load
  useEffect(() => {
    fetchDirectory('/root');
  }, [fetchDirectory]);

  // Initialize CodeMirror with line numbers and full-bleed layout extensions
  useEffect(() => {
    if (!editorRef.current) return;

    const startState = EditorState.create({
      doc: '// Select a file from the sidebar to edit',
      extensions: [
        keymap.of(defaultKeymap), 
        javascript(), 
        oneDark,
        lineNumbers(), // <-- Enabled line numbers gutter
        EditorView.lineWrapping, 
        EditorView.theme({
          "&": { 
            height: "100%", 
            fontSize: "13px",
            textAlign: "left"
          },
          ".cm-scroller": { 
            overflow: "auto", 
            height: "100%",
            fontFamily: "Menlo, Monaco, Consolas, 'Courier New', monospace"
          },
          ".cm-content": {
            caretColor: "#aeafad"
          },
          ".cm-gutters": {
            backgroundColor: "#1e1e1e",
            color: "#858585",
            border: "none"
          },
          "&.cm-focused": {
            outline: "none"
          }
        })
      ],
    });

    const view = new EditorView({
      state: startState,
      parent: editorRef.current,
    });

    viewRef.current = view;

    return () => {
      view.destroy();
    };
  }, []);

  return (
    <div style={{ display: 'flex', width: '100vw', height: '100vh', background: '#1e1e1e', color: '#fff', fontFamily: 'sans-serif', overflow: 'hidden', position: 'fixed', top: 0, left: 0 }}>
      {/* File Tree Sidebar */}
      <div style={{ width: '260px', minWidth: '260px', borderRight: '1px solid #333', display: 'flex', flexDirection: 'column', background: '#252526' }}>
        <div style={{ padding: '8px', background: '#2d2d2d', borderBottom: '1px solid #333', fontSize: '12px', wordBreak: 'break-all' }}>
          <strong>Path:</strong> {currentPath}
          {currentPath !== '/' && (
            <button 
              onClick={() => {
                const parent = currentPath.substring(0, currentPath.lastIndexOf('/')) || '/';
                fetchDirectory(parent);
              }}
              style={{ display: 'block', marginTop: '6px', fontSize: '11px', padding: '4px 8px', background: '#0e639c', color: '#fff', border: 'none', borderRadius: '3px', cursor: 'pointer' }}
            >
              ⬅ Back Up
            </button>
          )}
        </div>
        <div style={{ flex: 1, overflowY: 'auto', padding: '4px' }}>
          {files.map((file) => (
            <div
              key={file.path}
              onClick={() => {
                if (file.is_dir) {
                  fetchDirectory(file.path);
                } else {
                  loadFileContent(file.path);
                }
              }}
              style={{
                padding: '6px 8px',
                cursor: 'pointer',
                borderRadius: '3px',
                background: activeFile === file.path ? '#37373d' : 'transparent',
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
                fontSize: '12px'
              }}
            >
              <span>{file.is_dir ? '📁' : '📄'}</span>
              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{file.name}</span>
            </div>
          ))}
        </div>
      </div>

      {/* Editor Main Pane */}
      <div style={{ flex: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden', background: '#1e1e1e' }}>
        <div style={{ height: '35px', padding: '0 10px', background: '#2d2d2d', display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid #333' }}>
          <span style={{ fontSize: '12px', color: '#9cdcfe', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: '60%' }}>{activeFile || 'No file selected'}</span>
          <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
            <span style={{ fontSize: '11px', color: '#888' }}>{status}</span>
            <button onClick={saveFile} disabled={!activeFile} style={{ padding: '3px 10px', fontSize: '11px', background: activeFile ? '#0e639c' : '#444', color: '#fff', border: 'none', borderRadius: '3px', cursor: activeFile ? 'pointer' : 'default' }}>Save</button>
          </div>
        </div>
        <div ref={editorRef} style={{ flex: 1, width: '100%', overflow: 'hidden', textAlign: 'left' }} />
      </div>
    </div>
  );
}