import { useState } from 'react';
import { ChromeStorage } from '@/entrypoints/utils/chrome_storage';
import { isConfig } from '@/entrypoints/utils/validation';
import { importStr } from '../locales/locales';

async function selectConfigFile(): Promise<File | undefined> {
  if (typeof window.showOpenFilePicker === 'function') {
    try {
      const [handle] = await window.showOpenFilePicker({
        types: [
          { description: 'JSON', accept: { 'application/json': ['.json'] } },
        ],
      });
      return handle.getFile();
    } catch (error) {
      if (error instanceof Error && error.name === 'AbortError') return;
      if (!(error instanceof TypeError)) throw error;
    }
  }

  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.json';
    input.addEventListener('cancel', () => resolve(undefined));
    input.addEventListener('change', () => resolve(input.files?.[0]));
    input.click();
  });
}

export default function ImportButton() {
  const [loading, setLoading] = useState(false);

  const importConfig = async () => {
    setLoading(true);
    try {
      const file = await selectConfigFile();
      if (!file) return;
      const config: unknown = JSON.parse(await file.text());
      if (!isConfig(config)) {
        alert('error');
        return;
      }
      await ChromeStorage.setConfig({
        blockUsers: config.blockUsers,
        blockTags: config.blockTags,
      });
    } catch (error) {
      if (!(error instanceof SyntaxError)) console.error(error);
      alert('error');
    } finally {
      setLoading(false);
    }
  };

  return (
    <button
      type="button"
      className="import-button"
      onClick={() => void importConfig()}
      disabled={loading}
    >
      {loading ? 'loading...' : importStr}
    </button>
  );
}
