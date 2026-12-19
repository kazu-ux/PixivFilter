import { useEffect, useRef, useState } from 'react';
import Modal from './myModal';
import styles from './Block_tag.module.css';
import { useChromeStorage } from '../hooks/use_chrome_storage';
import { isBlockTags } from '../../utils/validation';
import {
  blockTagsStr,
  addDescriptionStr,
  uniqueErrorStr,
  addButtonStr,
  removeButtonStr,
} from '../locales/locales';

export const BlockTag = () => {
  const inputRef = useRef<HTMLInputElement>(null);
  const selectRef = useRef<HTMLSelectElement>(null);

  const [isModalOpen, setIsModalOpen] = useState(false);

  const openModal = () => setIsModalOpen(true);
  const closeModal = () => {
    setIsModalOpen(false);
    setInputValue('');
    setIsHidden(true);
  };

  const [inputValue, setInputValue] = useState('');
  const { value: blockTags, setValue: setBlockTags } = useChromeStorage('blockTags', isBlockTags);

  const [isHidden, setIsHidden] = useState(true);

  useEffect(() => {
    if (isModalOpen && inputRef.current) {
      inputRef.current.focus();
    }
  }, [isModalOpen]);

  const onClick = () => {
    const select = selectRef.current;
    if (!select || select.selectedOptions.length === 0) return;
    const selected = new Set(Array.from(select.selectedOptions, option => option.value));
    setBlockTags(blockTags.filter(tag => !selected.has(tag))).catch(console.error);
  };

  return (
    <div className='ng-config-container'>
      <div className='title-container'>
        <div className='ng-tag-title'>{blockTagsStr}</div>
        <div className='tags-count'>({blockTags.length})</div>
      </div>

      <div className='select-container'>
        <select ref={selectRef} className='tag-select' multiple name='tagNames'>
          {blockTags.map((tag) => {
            return (
              <option value={tag} key={tag}>
                {tag}
              </option>
            );
          })}
        </select>
        <div className={styles.buttonContainer}>
          <Modal isOpen={isModalOpen} onClose={closeModal}>
            <form
              action=''
              method='get'
              onSubmit={(e) => {
                e.preventDefault();
                // すでに登録されている場合は追加しない
                if (blockTags.includes(inputValue)) return;

                setBlockTags([...blockTags, inputValue]).then(closeModal).catch(console.error);
              }}
            >
              <div>{addDescriptionStr}</div>
              <input
                ref={inputRef}
                type='text'
                name='keyword'
                className='input'
                value={inputValue}
                onChange={(e) => {
                  const value = e.target.value;
                  setIsHidden(!blockTags.includes(value));
                  setInputValue(value);
                }}
              />
              <button type='submit'>{addButtonStr}</button>
              <div hidden={isHidden}>{uniqueErrorStr}</div>
            </form>
          </Modal>

          <button className='tag-add-button' name='add' onClick={openModal}>
            {addButtonStr}
          </button>

          <button className='tag-remove-button' name='remove' onClick={onClick}>
            {removeButtonStr}
          </button>
        </div>
      </div>
    </div>
  );
};
