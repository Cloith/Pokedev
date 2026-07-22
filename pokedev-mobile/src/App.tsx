import { useEffect, useRef, useState, Component } from 'react';
import type { ErrorInfo, ReactNode } from 'react';

const WS_URL = 'ws://100.96.106.122:8080/ws/terminal';

// Error Boundary to prevent full screen whiteouts on UI rendering crashes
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
  const [terminalOutput, setTerminalOutput] = useState<string>('✔ Connected to Pokedev Terminal Daemon\r\n');
  const [commandInput, setCommandInput] = useState('');
  const wsRef = useRef<WebSocket | null>(null);
  const terminalScrollRef = useRef<HTMLDivElement>(null);
  const outputScreenRef = useRef<HTMLDivElement>(null);

  // Function to calculate and send terminal size dimensions (cols x rows)
  const sendResizeMessage = () => {
    if (!wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) return;
    if (!outputScreenRef.current) return;

    const container = outputScreenRef.current;
    const width = container.clientWidth;
    const height = container.clientHeight;

    // Approximate character cell dimensions for a 12px monospace font
    const charWidth = 7.2;
    const charHeight = 16;

    const cols = Math.max(20, Math.floor(width / charWidth));
    const rows = Math.max(5, Math.floor(height / charHeight));

    // Send the resize control sequence expected by standard PTY daemons (e.g. JSON or escape payload)
    const resizePayload = JSON.stringify({ type: 'resize', cols, rows });
    wsRef.current.send(resizePayload);
  };

  // Connect WebSocket for Native Terminal on mount
  useEffect(() => {
    const ws = new WebSocket(WS_URL);
    wsRef.current = ws;

    ws.onopen = () => {
      // Send initial dimensions once connected
      sendResizeMessage();
    };

    ws.onmessage = (event) => {
      setTerminalOutput(prev => prev + event.data);
      if (terminalScrollRef.current) {
        terminalScrollRef.current.scrollTop = terminalScrollRef.current.scrollHeight;
      }
    };

    ws.onerror = () => {
      setTerminalOutput(prev => prev + '\r\n❌ WebSocket Error encountered\r\n');
    };

    ws.onclose = () => {
      setTerminalOutput(prev => prev + '\r\n⚠️ Terminal session closed.\r\n');
    };

    // Listen to window resize events to update the PTY dimensions dynamically
    const handleWindowResize = () => {
      sendResizeMessage();
    };
    window.addEventListener('resize', handleWindowResize);

    return () => {
      window.removeEventListener('resize', handleWindowResize);
      ws.close();
    };
  }, []);

  const sendCommand = (e: React.FormEvent) => {
    e.preventDefault();
    if (!wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) return;
    
    wsRef.current.send(commandInput + '\n');
    setTerminalOutput(prev => prev + '$ ' + commandInput + '\r\n');
    setCommandInput('');
    
    if (terminalScrollRef.current) {
      terminalScrollRef.current.scrollTop = terminalScrollRef.current.scrollHeight;
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', width: '100vw', height: '100vh', background: '#1e1e1e', color: '#fff', fontFamily: 'sans-serif', overflow: 'hidden', position: 'fixed', top: 0, left: 0, boxSizing: 'border-box' }}>
      {/* Top Header Bar */}
      <div style={{ height: '40px', minHeight: '40px', background: '#252526', display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0 12px', borderBottom: '1px solid #333', flexShrink: 0 }}>
        <span style={{ fontSize: '12px', color: '#fff', fontWeight: 'bold' }}>💻 Pokedev Full Terminal</span>
        <span style={{ fontSize: '11px', color: '#888' }}>Daemon Active</span>
      </div>

      {/* Main Terminal View Container */}
      <div style={{ flex: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden', background: '#1e1e1e', height: 'calc(100vh - 40px)', width: '100%' }}>
        <TabErrorBoundary>
          <div ref={outputScreenRef} style={{ display: 'flex', flexDirection: 'column', width: '100%', height: '100%', padding: '6px', overflow: 'hidden', background: '#1e1e1e', boxSizing: 'border-box' }}>
            <div style={{ background: '#2d2d2d', padding: '6px 10px', fontSize: '11px', color: '#ce9178', borderBottom: '1px solid #333', display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderRadius: '4px 4px 0 0', flexShrink: 0 }}>
              <span>🔌 <strong>Stream:</strong> Websocket Connected</span>
            </div>
            {/* Scrollable Output Screen */}
            <div ref={terminalScrollRef} style={{ flex: 1, background: '#111', padding: '10px', overflowY: 'auto', fontFamily: 'monospace', fontSize: '12px', color: '#4ec9b0', whiteSpace: 'pre-wrap', textAlign: 'left', minHeight: 0 }}>
              {terminalOutput}
            </div>
            {/* Input Form Bar */}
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
        </TabErrorBoundary>
      </div>
    </div>
  );
}