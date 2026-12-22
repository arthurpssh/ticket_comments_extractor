const express = require('express');
const path = require('path');

const app = express();
app.use(express.json());

// Health check
app.get('/api/health', (req, res) => {
  res.json({ status: 'ok' });
});

// Example API route - replace with your own logic
app.get('/api/hello', (req, res) => {
  res.json({ message: 'Hello from base-node24-vite-express!' });
});

// Static files and SPA fallback only in production
if (process.env.NODE_ENV !== 'development') {
  app.use(express.static(path.join(__dirname, '..', 'dist')));
  app.get('*', (req, res) => {
    res.sendFile(path.join(__dirname, '..', 'dist', 'index.html'));
  });
}

const PORT = process.env.PORT || 3001;
app.listen(PORT, () => {
  console.log('='.repeat(50));
  console.log('  base-node24-vite-express running on http://localhost:' + PORT);
  console.log('='.repeat(50));
});
