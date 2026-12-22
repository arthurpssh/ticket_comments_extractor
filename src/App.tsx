import { useState, useEffect } from 'react';

export default function App() {
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    fetch('/api/hello')
      .then(r => r.json())
      .then(data => setMessage(data.message))
      .catch(() => setMessage('Erro ao conectar com API'));
  }, []);

  return (
    <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', fontFamily: 'system-ui, sans-serif', background: '#f5f5f5' }}>
      <div style={{ background: 'white', borderRadius: '12px', padding: '2rem', boxShadow: '0 2px 8px rgba(0,0,0,0.1)', maxWidth: '400px', width: '100%', textAlign: 'center' }}>
        <h1 style={{ margin: '0 0 1rem', fontSize: '1.5rem' }}>base-node24-vite-express</h1>
        <p style={{ color: '#666', marginBottom: '1rem' }}>
          Template frontend puro + backend Express. Sem Cosmos, sem banco.
        </p>
        {message && (
          <div style={{ background: '#f0f9ff', border: '1px solid #bae6fd', borderRadius: '8px', padding: '1rem', color: '#0369a1' }}>
            API: {message}
          </div>
        )}
      </div>
    </div>
  );
}
