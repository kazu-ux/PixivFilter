import { ChromeStorage } from '../../utils/chrome_storage';
import { exportStr } from '../locales/locales';

const fileName = 'block_list.json';

async function exportConfig() {
  const handle = typeof window.showSaveFilePicker === 'function'
    ? await window.showSaveFilePicker({
        suggestedName: fileName,
        types: [{ description: 'JSON', accept: { 'application/json': ['.json'] } }],
      })
    : null;
  const [blockUsers, blockTags] = await Promise.all([
    ChromeStorage.getBlockUsers(), ChromeStorage.getBlockTags(),
  ]);
  const content = JSON.stringify({ blockUsers, blockTags });
  if (handle) {
    const writable = await handle.createWritable();
    await writable.write(content);
    await writable.close();
    return;
  }

  const blob = new Blob([content], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export default function ExportButton() {
  const onClick = () => {
    exportConfig().catch((error: unknown) => {
      if (error instanceof DOMException && error.name === 'AbortError') return;
      console.error(error);
    });
  };
  return <button className='export-button' onClick={onClick}>{exportStr}</button>;
}
