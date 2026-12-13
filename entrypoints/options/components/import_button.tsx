import { ChromeStorage } from '@/entrypoints/utils/chrome_storage';
import { isConfig } from '@/entrypoints/utils/validation';
import React from 'react';
import { importStr } from '../locales/locales';

const importConfig = async (text: string) => {
  const config: unknown = JSON.parse(text);
  if (!isConfig(config)) {
    alert('error');
    return false;
  }
  await ChromeStorage.setConfig({
    blockUsers: config.blockUsers,
    blockTags: config.blockTags,
  });
  location.reload();
  return true;
};

const ExportBotton = () => {
  const [active, setActive] = React.useState(true);

  const onClick = async () => {
    setActive(false);

    try {
      const handle = (
        await window.showOpenFilePicker({
          types: [
            {
              description: 'Json file',
              accept: { 'application/json': ['.json'] },
            },
          ],
        })
      )[0];
      const file = await handle.getFile();
      const text = await file.text();
      if (!(await importConfig(text))) {
        setActive(true);
        return;
      }
      setActive(true);
    } catch (error) {
      if (error instanceof Error) {
        if (error.name === 'AbortError') {
          setActive(true);
          // alert('error');
          return;
        }
        if (error.name === 'SyntaxError') {
          setActive(true);
          alert('error');
          return;
        }
      }

      const inputFileElement = document.createElement('input');
      inputFileElement.type = 'file';
      inputFileElement.multiple = false;
      inputFileElement.accept = '.json';
      inputFileElement.click();

      inputFileElement.addEventListener('cancel', () => {
        setActive(true);
      });
      inputFileElement.addEventListener('change', async () => {
        setActive(true);

        try {
          const file = inputFileElement.files?.[0];
          if (!file) return;
          const text = await file.text();
          await importConfig(text);
        } catch (error) {
          if (error instanceof SyntaxError) {
            setActive(true);
            alert('error');
            return;
          }
        }
      });
    }
  };

  return (
    <button className='import-button' onClick={onClick} disabled={!active}>
      {active ? importStr : 'loading...'}
    </button>
  );
};

export default ExportBotton;
