import { useEffect, useRef, useState, useCallback, Component } from 'react';
import type { ErrorInfo, ReactNode } from 'react';
import { Terminal } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import '@xterm/xterm/css/xterm.css';

import { EditorState } from '@codemirror/state';
import { EditorView, keymap, lineNumbers } from '@codemirror/view';
import { defaultKeymap } from '@codemirror/commands';
import { javascript } from '@codemirror/lang-javascript';
import { oneDark } from '@codemirror/theme-one-dark';
import { CapacitorHttp } from '@capacitor/core';

const WS_URL = 'ws://100.96.106.122:8080/ws/terminal';
const API_URL = 'http://100.96.106.122:8080';

interface FileItem {
  name: string;
  path: string;
  is_dir: boolean;
}

class TabErrorBoundary extends Component<{ children: ReactNode }, { hasError: boolean; error: Error | null }> {
  constructor(props: { children: ReactNode }) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error: Error) {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error("TabErrorBoundary caught an error:", error, errorInfo);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div style={{ padding: '20px', color: '#ff6b6b', background: '#1e1e1e', height: '100%', fontFamily: 'monospace', fontSize: '12px', overflow: 'auto' }}>
          <h3>⚠️ View Rendering Error</h3>
          <p>{this.state.error?.toString()}</p>
        </div>
      );
    }
    return this.props.children;
  }
}

export default function App() {
  const [activeTab, setActiveTab] = useState<'editor' | 'terminal'>('editor');

  const terminalContainerRef = useRef<HTMLDivElement>(null);
  const termRef = useRef<Terminal | null>(null);
  const fitAddonRef = useRef<FitAddon | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const [commandInput, setCommandInput] = useState('');
  const [zoomLevel, setZoomLevel] = useState<number>(0.8);

  const editorRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<EditorView | null>(null);
  const [currentPath, setCurrentPath] = useState('/root');
  const [files, setFiles] = useState<FileItem[]>([]);
  const [activeFile, setActiveFile] = useState('');
  const [status, setStatus] = useState('Idle');

  useEffect(() => {
    if (activeTab !== 'terminal' || !terminalContainerRef.current) return;

    const term = new Terminal({
      cursorBlink: true,
      fontSize: 12,
      fontFamily: 'monospace',
      theme: {
        background: '#111111',
        foreground: '#4ec9b0',
      }
    });

    const fitAddon = new FitAddon();
    term.loadAddon(fitAddon);
    fitAddonRef.current = fitAddon;

    term.open(terminalContainerRef.current);
    termRef.current = term;
    fitAddon.fit();

    const ws = new WebSocket(WS_URL);
    ws.binaryType = 'arraybuffer';
    wsRef.current = ws;

    ws.onopen = () => {
      term.writeln('✔ Connected to Pokedev Terminal Daemon');
      if (term.cols && term.rows) {
        ws.send(JSON.stringify({ type: 'resize', cols: term.cols, rows: term.rows }));
      }
    };

    ws.onmessage = (event) => {
      if (event.data instanceof ArrayBuffer) {
        term.write(new Uint8Array(event.data));
      } else {
        term.write(event.data);
      }
    };

    ws.onerror = () => {
      term.writeln('\r\n❌ WebSocket Error encountered');
    };

    ws.onclose = () => {
      term.writeln('\r\n⚠️ Terminal session closed.');
    };

    term.onData((data) => {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(data);
      }
    });

    const handleResize = () => {
      if (fitAddonRef.current && termRef.current) {
        fitAddonRef.current.fit();
        if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
          wsRef.current.send(JSON.stringify({ type: 'resize', cols: termRef.current.cols, rows: termRef.current.cols }));
        }
      }
    };

    window.addEventListener('resize', handleResize);

    return () => {
      window.removeEventListener('resize', handleResize);
      ws.close();
      term.dispose();
    };
  }, [activeTab]);

  useEffect(() => {
    if (activeTab !== 'editor' || !editorRef.current) return;

    const startState = EditorState.create({
      doc: '// Select a file from the sidebar to edit',
      extensions: [
        keymap.of(defaultKeymap), 
        javascript(), 
        oneDark,
        lineNumbers(),
        EditorView.lineWrapping, 
        EditorView.theme({
          "&": { height: "100%", fontSize: "13px", textAlign: "left" },
          ".cm-scroller": { overflow: "auto", height: "100%", fontFamily: "Menlo, Monaco, Consolas, monospace" },
          ".cm-content": { caretColor: "#aeafad" },
          ".cm-gutters": { backgroundColor: "#1e1e1e", color: "#858585", border: "none" },
          "&.cm-focused": { outline: "none" }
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
  }, [activeTab]);

  const fetchDirectory = useCallback(async (path: string) => {
    try {
      setStatus('Loading...');
      // Explicitly format and encode URL for native bridge safety
      const targetUrl = `${API_URL}/api/files?path=${encodeURIComponent(path)}`;
      
      const response = await CapacitorHttp.get({
        url: targetUrl,
        headers: { 
          'Content-Type': 'application/json',
          'Accept': 'application/json'
        }
      });

      if (response.status === 200 && Array.isArray(response.data)) {
        setFiles(response.data);
        setCurrentPath(path);
        setStatus('Idle');
      } else {
        setStatus(`Denied (${response.status})`);
      }
    } catch (err: any) {
      console.error("CAPACITOR HTTP ERROR:", err);
      setStatus('Connection Error');
    }
  }, []);

  const loadFileContent = async (filePath: string) => {
    try {
      setStatus(`Loading...`);
      const response = await CapacitorHttp.get({
        url: `${API_URL}/api/file/read?path=${encodeURIComponent(filePath)}`,
        headers: { 'Content-Type': 'application/json' }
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

  const saveFile = async () => {
    if (!viewRef.current || !activeFile) return;
    try {
      setStatus('Saving...');
      const content = viewRef.current.state.doc.toString();
      await CapacitorHttp.post({
        url: `${API_URL}/api/file/write`,
        headers: { 'Content-Type': 'application/json' },
        data: { path: activeFile, content }
      });
      setStatus('Saved');
    } catch (err: any) {
      setStatus('Error saving');
    }
  };

  useEffect(() => {
    if (activeTab === 'editor') {
      fetchDirectory('/root');
    }
  }, [activeTab, fetchDirectory]);

  const cycleZoom = () => {
    setZoomLevel((prev) => (prev === 0.8 ? 0.65 : prev === 0.65 ? 0.5 : 0.8));
    setTimeout(() => {
      if (fitAddonRef.current && termRef.current) {
        fitAddonRef.current.fit();
        if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
          wsRef.current.send(JSON.stringify({ type: 'resize', cols: termRef.current.cols, rows: termRef.current.rows }));
        }
      }
    }, 50);
  };

  const sendCommand = (e: React.FormEvent) => {
    e.preventDefault();
    if (!wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) return;
    wsRef.current.send(commandInput + '\n');
    setCommandInput('');
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', width: '100vw', height: '100vh', background: '#1e1e1e', color: '#fff', fontFamily: 'sans-serif', overflow: 'hidden', position: 'fixed', top: 0, left: 0, boxSizing: 'border-box' }}>
      <div style={{ height: '40px', minHeight: '40px', background: '#252526', display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0 12px', borderBottom: '1px solid #333', flexShrink: 0 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
          <span style={{ fontSize: '12px', color: '#fff', fontWeight: 'bold' }}>💻 Pokedev Manager</span>
          <div style={{ display: 'flex', gap: '4px' }}>
            <button
              onClick={() => setActiveTab('editor')}
              style={{ padding: '3px 8px', fontSize: '11px', background: activeTab === 'editor' ? '#0e639c' : '#333', color: '#fff', border: 'none', borderRadius: '3px', cursor: 'pointer' }}
            >
              Editor
            </button>
            <button
              onClick={() => setActiveTab('terminal')}
              style={{ padding: '3px 8px', fontSize: '11px', background: activeTab === 'terminal' ? '#0e639c' : '#333', color: '#fff', border: 'none', borderRadius: '3px', cursor: 'pointer' }}
            >
              Terminal
            </button>
          </div>
        </div>

        <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
          {activeTab === 'terminal' && (
            <button 
              onClick={cycleZoom} 
              style={{ background: '#333', color: '#4ec9b0', border: '1px solid #555', borderRadius: '3px', fontSize: '10px', padding: '2px 6px', cursor: 'pointer' }}
            >
              Zoom: {Math.round(zoomLevel * 100)}%
            </button>
          )}
          <span style={{ fontSize: '11px', color: '#888' }}>Daemon Active</span>
        </div>
      </div>

      <div style={{ flex: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden', background: '#1e1e1e', height: 'calc(100vh - 40px)', width: '100%' }}>
        <TabErrorBoundary>
          {activeTab === 'editor' ? (
            <div style={{ display: 'flex', width: '100%', height: '100%', overflow: 'hidden', background: '#1e1e1e' }}>
              <div style={{ width: '260px', minWidth: '260px', borderRight: '1px solid #333', display: 'flex', flexDirection: 'column', background: '#252526' }}>
                <div style={{ padding: '8px', background: '#2d2d2d', borderBottom: '1px solid #333', fontSize: '12px', wordBreak: 'break-all' }}>
                  <strong>Path:</strong> {currentPath}
                  {currentPath !== '.' && currentPath !== '/' && (
                    <button 
                      onClick={() => {
                        const parent = currentPath.substring(0, currentPath.lastIndexOf('/')) || '.';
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
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', width: '100%', height: '100%', padding: '6px', overflow: 'hidden', background: '#1e1e1e', boxSizing: 'border-box' }}>
              <div style={{ background: '#2d2d2d', padding: '6px 10px', fontSize: '11px', color: '#ce9178', borderBottom: '1px solid #333', display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderRadius: '4px 4px 0 0', flexShrink: 0 }}>
                <span>🔌 <strong>Stream:</strong> Xterm.js Active</span>
              </div>
              
              <div style={{ flex: 1, background: '#111', padding: '6px', overflow: 'auto', minHeight: 0, textAlign: 'left', position: 'relative' }}>
                <div style={{ transform: `scale(${zoomLevel})`, transformOrigin: 'top left', width: `${100 / zoomLevel}%`, height: `${100 / zoomLevel}%` }}>
                  <div ref={terminalContainerRef} style={{ width: '100%', height: '100%' }} />
                </div>
              </div>

              <form onSubmit={sendCommand} style={{ display: 'flex', background: '#252526', padding: '6px', borderTop: '1px solid #333', flexShrink: 0, gap: '6px' }}>
                <input
                  type="text"
                  value={commandInput}
                  onChange={(e) => setCommandInput(e.target.value)}
                  placeholder="Type command..."
                  style={{ flex: 1, background: '#1e1e1e', border: '1px solid #444', color: '#fff', padding: '6px 8px', borderRadius: '3px', fontSize: '12px', outline: 'none' }}
                />
                <button type="submit" style={{ padding: '6px 12px', background: '#0e639c', color: '#fff', border: 'none', borderRadius: '3px', fontSize: '12px', cursor: 'pointer' }}>Send</button>
              </form>
            </div>
          )}
        </TabErrorBoundary>
      </div>
    </div>
  );
}