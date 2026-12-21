// Ported from WordListView.swift

import { iconMarkup } from '../icons.js';
import { escapeHTML, openSheet, closeSheet, showToast } from '../ui.js';
import { CardTextRules, CardFrontSide } from '../models.js';
import { formatDateAbbrev } from '../dateutils.js';

const FILTERS = [
  { key: 'all', label: 'All' },
  { key: 'newWords', label: 'New Words' },
  { key: 'toStudy', label: 'To Review' },
  { key: 'studied', label: 'Studied' },
];

const LONG_PRESS_MS = 500;

export class WordBaseView {
  constructor(container, store, actions) {
    this.container = container;
    this.store = store;
    this.actions = actions;

    this.mode = 'grid'; // 'grid' | 'detail'
    this.currentCollection = null;
    this.searchText = '';
    this.selectedFilter = 'all';
    this.selectionMode = false;
    this.selectedIDs = new Set();
    this.isActive = true;

    this._unsub = store.subscribe(() => this.onStoreChange());
    container.addEventListener('scroll', () => this.updateScrollArrows(), { passive: true });
  }

  showGrid() {
    this.mode = 'grid';
    this.currentCollection = null;
    this.render();
    this.container.scrollTop = 0;
  }

  activate() { this.isActive = true; this.render(); }
  deactivate() { this.isActive = false; }

  onStoreChange() {
    if (!this.isActive) return;
    if (this.mode === 'detail' && this.currentCollection && !this.store.collections.some(c => c.id === this.currentCollection.id)) {
      this.mode = 'grid';
      this.currentCollection = null;
    }
    this.render();
  }

  render() {
    this.container.innerHTML = this.mode === 'grid' ? this.renderGrid() : this.renderDetail();
    this.bind();
    this.updateScrollArrows();
  }

  // The arrows show only when there is somewhere to go.
  updateScrollArrows() {
    const up = this.container.querySelector('[data-action="scroll-top"]');
    const down = this.container.querySelector('[data-action="scroll-bottom"]');
    if (!up || !down) return;
    const { scrollTop, scrollHeight, clientHeight } = this.container;
    up.hidden = scrollTop < 8;
    down.hidden = scrollHeight - clientHeight - scrollTop < 8;
  }

  // ---------- Collections grid ----------

  renderGrid() {
    const metrics = this.store.collectionTileMetrics();
    return `
      <div class="wl-header" style="padding-top:12px;padding-bottom:6px;">
        <h1 class="page-title">Collections</h1>
        <div style="flex:1"></div>
        <button class="icon-btn" data-action="open-settings">${iconMarkup('gear')}</button>
      </div>
      <div class="collections-grid">
        ${this.store.collectionsPinnedFirst().map(c => this.renderTile(c, metrics[c.id])).join('')}
      </div>
      <div class="float-layer">
        <button class="fab" data-action="create-collection">${iconMarkup('plus')}</button>
      </div>
    `;
  }

  renderTile(collection, m) {
    const metrics = m || { total: 0, newCount: 0, toStudy: 0, studiedCount: 0 };
    return `
      <div class="collection-tile" data-action="open-collection" data-id="${collection.id}">
        <div class="ct-title-row">${iconMarkup('stackFill')}<span class="ct-title">${escapeHTML(collection.title)}</span>${collection.pinned ? `<span class="ct-pin">${iconMarkup('pin')}</span>` : ''}</div>
        <div class="ct-bottom">
          <div>
            <div class="ct-count">${metrics.total}</div>
            <div class="ct-count-label">cards</div>
          </div>
          <div class="ct-status-lines">
            <div class="ct-status-line"><span style="color:var(--status-new)">${iconMarkup('sparkles')}</span><span class="n">${metrics.newCount}</span></div>
            <div class="ct-status-line"><span style="color:var(--accent)">${iconMarkup('clock')}</span><span class="n">${metrics.toStudy}</span></div>
            <div class="ct-status-line"><span style="color:var(--status-studied)">${iconMarkup('checkSeal')}</span><span class="n">${metrics.studiedCount}</span></div>
          </div>
        </div>
      </div>
    `;
  }

  // ---------- Collection detail ----------

  get filteredItems() {
    const query = this.searchText.trim().toLowerCase();
    const items = this.store.items_in(this.currentCollection.id);
    return items.filter(item => {
      const matchesSearch = !query || item.english.toLowerCase().includes(query) || item.translation.toLowerCase().includes(query);
      let matchesFilter = true;
      if (this.selectedFilter !== 'all') matchesFilter = this.store.learningBucket(item) === this.selectedFilter;
      return matchesSearch && matchesFilter;
    });
  }

  get isLinked() {
    return this.store.isLinked(this.currentCollection.id);
  }

  renderDetail() {
    const items = this.filteredItems;
    const hasQuery = this.searchText.trim().length > 0;
    return `
      <div class="wl-header">
        <button class="icon-btn sm" data-action="back-to-grid">${iconMarkup('arrowLeft')}</button>
        <span class="wl-title">${escapeHTML(this.currentCollection.title)}</span>
        ${this.isLinked ? `
        <button class="sheet-refresh" data-action="refresh-sheet" aria-label="Refresh from Google Sheet">${iconMarkup('refresh')}</button>
        ` : `
        <button class="icon-btn sm" data-action="swap-collection">${iconMarkup('swap')}</button>
        `}
        <button class="wl-select-btn" data-action="toggle-selection">${this.selectionMode ? 'Done' : 'Select'}</button>
      </div>
      <div class="search-bar">
        ${iconMarkup('search')}
        <input type="text" id="search-input" placeholder="Search Word or Translation" value="${escapeHTML(this.searchText)}">
      </div>
      <div class="filter-chips">
        ${FILTERS.map(f => `<button class="chip ${this.selectedFilter === f.key ? 'active' : ''}" data-filter="${f.key}">${f.label}</button>`).join('')}
      </div>
      <div class="word-list" id="word-list">
        ${this.renderWordListInner(items, hasQuery)}
      </div>
      <div class="float-layer">
        <div class="scroll-arrows">
          <button class="scroll-arrow up" data-action="scroll-top" aria-label="Scroll to top" hidden>${iconMarkup('chevronDown')}</button>
          <button class="scroll-arrow" data-action="scroll-bottom" aria-label="Scroll to bottom" hidden>${iconMarkup('chevronDown')}</button>
        </div>
        <button class="fab ${this.selectionMode ? 'danger' : ''}" data-action="fab-action" ${this.selectionMode && this.selectedIDs.size === 0 ? 'disabled' : ''}>
          ${iconMarkup(this.selectionMode ? 'trash' : 'plus')}
        </button>
      </div>
    `;
  }

  renderWordListInner(items, hasQuery) {
    return items.length === 0 ? this.renderEmpty(hasQuery) : items.map(i => this.renderWordRow(i)).join('');
  }

  renderEmpty(hasQuery) {
    return `
      <div class="empty-state">
        ${iconMarkup('circleDashed')}
        <div class="es-title">${hasQuery ? 'No cards match your search.' : 'No cards in this collection yet.'}</div>
        ${!hasQuery ? '<div class="es-sub">Tap + to add your first card.</div>' : ''}
      </div>
    `;
  }

  renderWordRow(item) {
    const isSelected = this.selectedIDs.has(item.id);
    const front = item.frontSide === CardFrontSide.english ? item.english : item.translation;
    const back = item.frontSide === CardFrontSide.english ? item.translation : item.english;
    return `
      <div class="word-row ${isSelected ? 'selected' : ''}" data-action="word-row" data-id="${item.id}">
        ${this.selectionMode ? `<span class="sel-circle ${isSelected ? 'checked' : ''}">${isSelected ? iconMarkup('check') : ''}</span>` : ''}
        <div class="wr-main">
          <div class="wr-front">${escapeHTML(front)}</div>
          <div class="wr-back">${escapeHTML(back)}</div>
        </div>
        <div class="wr-meta">
          <div class="wr-meta-label">Next review</div>
          <div class="wr-meta-value">${formatDateAbbrev(item.nextReview)}</div>
        </div>
      </div>
    `;
  }

  // ---------- Bindings ----------

  bind() {
    this.container.querySelectorAll('[data-action="open-settings"]').forEach(b => b.onclick = () => this.actions.openSettings());

    if (this.mode === 'grid') {
      this.container.querySelectorAll('[data-action="open-collection"]').forEach(tile => {
        this.bindPress(tile, () => this.openCollection(tile.dataset.id), () => this.openCollectionMenu(tile.dataset.id));
      });
      const createBtn = this.container.querySelector('[data-action="create-collection"]');
      if (createBtn) createBtn.onclick = () => this.openCreateCollection();
      return;
    }

    // detail mode
    this.container.querySelector('[data-action="back-to-grid"]').onclick = () => this.showGrid();
    this.container.querySelector('[data-action="scroll-top"]').onclick = () => this.container.scrollTo({ top: 0, behavior: 'smooth' });
    this.container.querySelector('[data-action="scroll-bottom"]').onclick = () => this.container.scrollTo({ top: this.container.scrollHeight, behavior: 'smooth' });
    const refresh = this.container.querySelector('[data-action="refresh-sheet"]');
    if (refresh) refresh.onclick = () => this.refreshSheet(refresh);
    const swap = this.container.querySelector('[data-action="swap-collection"]');
    if (swap) swap.onclick = () => this.store.swapWordAndTranslation(this.currentCollection.id);
    const select = this.container.querySelector('[data-action="toggle-selection"]');
    if (select) select.onclick = () => {
      this.selectionMode = !this.selectionMode;
      if (!this.selectionMode) this.selectedIDs.clear();
      this.render();
    };

    const search = this.container.querySelector('#search-input');
    search.oninput = () => { this.searchText = search.value; this.refreshWordList(); };

    this.container.querySelectorAll('.chip').forEach(chip => {
      chip.onclick = () => {
        this.selectedFilter = chip.dataset.filter;
        this.container.querySelectorAll('.chip').forEach(c => c.classList.toggle('active', c === chip));
        this.refreshWordList();
      };
    });

    this.bindWordRows();

    const fab = this.container.querySelector('[data-action="fab-action"]');
    if (fab) fab.onclick = () => {
      if (this.selectionMode) {
        if (this.isLinked) { this.confirmDeleteSheetWords([...this.selectedIDs]); return; }
        this.store.deleteItems(this.selectedIDs);
        this.selectedIDs.clear();
        this.selectionMode = false;
        this.render();
      } else {
        this.openAddActions();
      }
    };
  }

  // Re-renders only the word list (keeps the search input focused/caret position intact).
  refreshWordList() {
    const items = this.filteredItems;
    const hasQuery = this.searchText.trim().length > 0;
    const list = this.container.querySelector('#word-list');
    list.innerHTML = this.renderWordListInner(items, hasQuery);
    this.bindWordRows();
    this.updateScrollArrows();

    const fab = this.container.querySelector('[data-action="fab-action"]');
    if (fab) fab.disabled = this.selectionMode && this.selectedIDs.size === 0;
  }

  bindWordRows() {
    this.container.querySelectorAll('[data-action="word-row"]').forEach(row => {
      const id = row.dataset.id;
      this.bindPress(row, () => {
        if (this.selectionMode) {
          if (this.selectedIDs.has(id)) this.selectedIDs.delete(id); else this.selectedIDs.add(id);
          this.refreshWordList();
        } else {
          this.editWord(id);
        }
      }, () => { if (!this.selectionMode) this.openWordMenu(id); });
    });
  }

  // A tap and a long press (or right click) on the same element.
  bindPress(el, onTap, onLongPress) {
    let timer = null;
    let fired = false;
    let startX = 0;
    let startY = 0;
    const cancel = () => { clearTimeout(timer); timer = null; el.classList.remove('pressing'); };
    const fire = () => {
      cancel();
      if (fired) return; // the timer and `contextmenu` can both report one press
      fired = true;
      navigator.vibrate?.(15); // Android only: iOS has no vibration for web apps
      onLongPress();
    };
    el.addEventListener('pointerdown', (e) => {
      fired = false;
      if (e.button !== 0) return;
      startX = e.clientX;
      startY = e.clientY;
      el.classList.add('pressing');
      timer = setTimeout(fire, LONG_PRESS_MS);
    });
    el.addEventListener('pointermove', (e) => { if (Math.hypot(e.clientX - startX, e.clientY - startY) > 10) cancel(); });
    el.addEventListener('pointerup', cancel);
    el.addEventListener('pointerleave', cancel);
    el.addEventListener('pointercancel', cancel);
    el.addEventListener('contextmenu', (e) => { e.preventDefault(); fire(); });
    el.addEventListener('click', () => { if (!fired) onTap(); }); // releasing a long press is not a tap
  }

  editWord(id) {
    const item = this.store.items.find(i => i.id === id);
    if (item) this.openWordEditor({ mode: 'edit', item });
  }

  // A bottom sheet with one button per action.
  openMenu(title, actions) {
    openSheet({
      title,
      bodyHTML: actions.map(([label, , style = ''], i) => `<button class="secondary-list-btn ${style}" data-index="${i}">${label}</button>`).join('')
        + '<button class="secondary-list-btn" data-index="cancel">Cancel</button>',
      showHeader: false,
      onOpen: (body) => body.querySelectorAll('[data-index]').forEach(button => {
        button.onclick = () => { closeSheet(); actions[button.dataset.index]?.[1](); };
      }),
    });
  }

  openWordMenu(id) {
    this.openMenu('Card', [
      ['Edit', () => this.editWord(id)],
      ['Delete', () => (this.isLinked ? this.confirmDeleteSheetWords([id]) : this.confirmDeleteWord(id)), 'destructive'],
    ]);
  }

  openCollectionMenu(id) {
    const collection = this.store.collections.find(c => c.id === id);
    if (!collection) return;
    this.openMenu(collection.title, [
      [collection.pinned ? 'Unpin' : 'Pin', () => this.store.togglePinCollection(id)],
      ['Rename', () => this.openRenameCollection(id)],
      ['Delete', () => this.confirmDeleteCollection(id), 'destructive'],
    ]);
  }

  openRenameCollection(id) {
    const collection = this.store.collections.find(c => c.id === id);
    if (!collection) return;
    openSheet({
      title: 'Rename Collection',
      bodyHTML: `
        <div class="form-row">
          <label>Collection Name</label>
          <input type="text" id="rename-collection-title" value="${escapeHTML(collection.title)}">
        </div>
      `,
      doneLabel: 'Save',
      onDone: () => {
        const title = document.getElementById('rename-collection-title').value;
        if (!title.trim()) return false;
        this.store.renameCollection(id, title);
      },
      onOpen: (body) => body.querySelector('#rename-collection-title').focus(),
    });
  }

  openCollection(id) {
    const collection = this.store.collections.find(c => c.id === id);
    if (!collection) return;
    this.currentCollection = collection;
    this.mode = 'detail';
    this.searchText = '';
    this.selectedFilter = 'all';
    this.selectionMode = false;
    this.selectedIDs.clear();
    this.render();
    this.container.scrollTop = 0;
    this.updateScrollArrows();
  }

  confirmDeleteCollection(id) {
    const collection = this.store.collections.find(c => c.id === id);
    if (!collection) return;
    openSheet({
      title: 'Delete Collection',
      bodyHTML: `
        <p style="font-size:14px;color:var(--text-secondary);margin:8px 0 16px;">Delete "${escapeHTML(collection.title)}" and all its cards? This cannot be undone.</p>
        <button class="secondary-list-btn destructive" data-action="confirm-delete">Delete Collection</button>
        <button class="secondary-list-btn" data-action="cancel">Cancel</button>
      `,
      showHeader: false,
      onOpen: (body) => {
        body.querySelector('[data-action="confirm-delete"]').onclick = () => { this.store.deleteCollection(id); closeSheet(); };
        body.querySelector('[data-action="cancel"]').onclick = () => closeSheet();
      },
    });
  }

  confirmDeleteWord(id) {
    openSheet({
      title: 'Delete Card',
      bodyHTML: `
        <button class="secondary-list-btn destructive" data-action="confirm-delete">Delete</button>
        <button class="secondary-list-btn" data-action="cancel">Cancel</button>
      `,
      showHeader: false,
      onOpen: (body) => {
        body.querySelector('[data-action="confirm-delete"]').onclick = () => { this.store.deleteItems(new Set([id])); closeSheet(); };
        body.querySelector('[data-action="cancel"]').onclick = () => closeSheet();
      },
    });
  }

  confirmDeleteSheetWords(ids) {
    const collectionID = this.currentCollection.id;
    openSheet({
      title: 'Delete Card',
      bodyHTML: `
        <p style="font-size:14px;color:var(--text-secondary);margin:8px 0 16px;">Cards to delete: ${ids.length}. Their rows will be deleted from the Google Sheet too.</p>
        <button class="secondary-list-btn destructive" data-action="confirm-delete">Delete</button>
        <button class="secondary-list-btn" data-action="cancel">Cancel</button>
      `,
      showHeader: false,
      onOpen: (body) => {
        body.querySelector('[data-action="confirm-delete"]').onclick = () => { closeSheet(); this.deleteSheetWords(collectionID, ids); };
        body.querySelector('[data-action="cancel"]').onclick = () => closeSheet();
      },
    });
  }

  async deleteSheetWords(collectionID, ids) {
    showToast('Deleting from the sheet…');
    try {
      await this.store.deleteSheetWords(collectionID, ids);
      this.selectedIDs.clear();
      this.selectionMode = false;
      this.render();
      showToast('Deleted.');
    } catch (error) {
      showToast(error.message);
    }
  }

  openCreateCollection() {
    openSheet({
      title: 'Create Collection',
      bodyHTML: `
        <div class="form-row">
          <label>Collection Name</label>
          <input type="text" id="new-collection-title" placeholder="Title">
        </div>
      `,
      doneLabel: 'Create',
      onDone: () => {
        const title = document.getElementById('new-collection-title').value;
        if (!title.trim()) return false;
        this.store.createCollection(title);
      },
      onOpen: (body) => body.querySelector('#new-collection-title').focus(),
    });
  }

  openAddActions() {
    if (this.isLinked) { this.openSheetActions(); return; }
    openSheet({
      title: 'Add to Collection',
      bodyHTML: `
        <button class="secondary-list-btn" data-action="add-card">Add Card</button>
        <button class="secondary-list-btn" data-action="import-csv">Import CSV</button>
        <button class="secondary-list-btn" data-action="connect-sheet">Connect Google Sheet</button>
        <button class="secondary-list-btn" data-action="cancel">Cancel</button>
      `,
      showHeader: false,
      onOpen: (body) => {
        body.querySelector('[data-action="add-card"]').onclick = () => { closeSheet(); this.openWordEditor({ mode: 'add' }); };
        body.querySelector('[data-action="import-csv"]').onclick = () => { closeSheet(); this.triggerCSVImport(); };
        body.querySelector('[data-action="connect-sheet"]').onclick = () => { closeSheet(); this.openLinkPrompt(); };
        body.querySelector('[data-action="cancel"]').onclick = () => closeSheet();
      },
    });
  }

  // ---------- Google Sheet ----------

  openSheetActions() {
    const id = this.currentCollection.id;
    openSheet({
      title: 'Google Sheet',
      bodyHTML: `
        <button class="secondary-list-btn" data-action="add-card">Add Card</button>
        <button class="secondary-list-btn" data-action="change-link">Change Link</button>
        <button class="secondary-list-btn" data-action="disconnect">Disconnect</button>
        <button class="secondary-list-btn" data-action="cancel">Cancel</button>
      `,
      showHeader: false,
      onOpen: (body) => {
        body.querySelector('[data-action="add-card"]').onclick = () => { closeSheet(); this.openWordEditor({ mode: 'add' }); };
        body.querySelector('[data-action="change-link"]').onclick = () => { closeSheet(); this.openLinkPrompt(); };
        body.querySelector('[data-action="disconnect"]').onclick = () => { closeSheet(); this.store.disconnectSheet(id); };
        body.querySelector('[data-action="cancel"]').onclick = () => closeSheet();
      },
    });
  }

  async saveSheetWord(item, english, translation, frontSide) {
    showToast('Saving to the sheet…');
    try {
      await this.store.saveSheetWord(item.id, english, translation, frontSide);
      showToast('Saved.');
    } catch (error) {
      showToast(error.message);
      this.openWordEditor({ mode: 'edit', item: { ...item, english, translation, frontSide } });
    }
  }

  async addSheetWord(collectionID, english, translation, frontSide) {
    showToast('Adding to the sheet…');
    try {
      await this.store.addSheetWord(collectionID, english, translation, frontSide);
      showToast('Added.');
    } catch (error) {
      showToast(error.message);
      this.openWordEditor({ mode: 'add', item: { english, translation, frontSide } });
    }
  }

  openLinkPrompt() {
    const collection = this.currentCollection;
    openSheet({
      title: 'Google Sheet',
      bodyHTML: `
        <div class="form-row">
          <label>Sheet link</label>
          <input type="text" id="sheet-link" autocapitalize="off" autocorrect="off" spellcheck="false" value="${escapeHTML(collection.sheetURL || '')}">
          <label>Column 1: phrase, column 2: translation. The collection will mirror the sheet.</label>
        </div>
      `,
      doneLabel: 'Connect',
      onDone: () => {
        const link = document.getElementById('sheet-link').value;
        if (!link.trim()) return false;
        this.connectSheet(collection.id, link);
      },
    });
  }

  async connectSheet(collectionID, link) {
    showToast('Loading the sheet…');
    let rows;
    try {
      rows = await this.store.fetchSheetRows(link);
    } catch (error) {
      showToast(error.message);
      return;
    }
    const connect = () => {
      this.selectionMode = false;
      this.selectedIDs.clear();
      this.store.connectSheet(collectionID, link, rows);
      showToast('Google Sheet connected.');
    };
    const removals = this.store.removalCount(collectionID, rows);
    if (removals === 0) { connect(); return; }

    openSheet({
      title: 'Replace Cards?',
      bodyHTML: `
        <p style="font-size:14px;color:var(--text-secondary);margin:8px 0 16px;">Cards not in the sheet will be deleted with their progress: ${removals}.</p>
        <button class="secondary-list-btn destructive" data-action="confirm-replace">Replace</button>
        <button class="secondary-list-btn" data-action="cancel">Cancel</button>
      `,
      showHeader: false,
      onOpen: (body) => {
        body.querySelector('[data-action="confirm-replace"]').onclick = () => { closeSheet(); connect(); };
        body.querySelector('[data-action="cancel"]').onclick = () => closeSheet();
      },
    });
  }

  async refreshSheet(button) {
    button.disabled = true;
    try {
      await this.store.syncSheet(this.currentCollection.id);
    } catch (error) {
      showToast(error.message);
    } finally {
      button.disabled = false;
    }
  }

  triggerCSVImport() {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.csv,text/csv,text/plain';
    input.onchange = () => {
      const file = input.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        const summary = this.store.importCSV(String(reader.result), this.currentCollection.id);
        showToast(`Import completed. Added ${summary.added}, skipped ${summary.skipped}.`);
      };
      reader.onerror = () => showToast('Could not read CSV file.');
      reader.readAsText(file, 'utf-8');
    };
    input.click();
  }

  openWordEditor({ mode, item = null }) {
    const english = item ? item.english : '';
    const translation = item ? item.translation : '';
    const frontSideInit = item ? item.frontSide : CardFrontSide.english;

    const body = `
      <div class="form-row">
        <label>Word</label>
        <textarea id="we-english" rows="4">${escapeHTML(english)}</textarea>
      </div>
      <div class="form-row">
        <label>Translation</label>
        <textarea id="we-translation" rows="4">${escapeHTML(translation)}</textarea>
      </div>
      <div class="form-row">
        <label>Front Side</label>
        <div class="segmented" id="we-front-side">
          <button data-value="english" class="${frontSideInit === 'english' ? 'active' : ''}">Word</button>
          <button data-value="translation" class="${frontSideInit === 'translation' ? 'active' : ''}">Translation</button>
        </div>
      </div>
    `;

    let frontSide = frontSideInit;
    const collectionID = this.currentCollection.id;
    const linked = this.isLinked;

    openSheet({
      title: mode === 'add' ? 'Add Card' : 'Edit Card',
      bodyHTML: body,
      doneLabel: 'Save',
      onDone: () => {
        const oneLine = (id) => document.getElementById(id).value.replace(/\s*[\r\n]+\s*/g, ' ');
        const eng = oneLine('we-english');
        const tr = oneLine('we-translation');
        if (!eng.trim() || !tr.trim()) return false;
        const max = CardTextRules.maxRecommendedLength; // a sheet takes any length, so its cards are not limited
        if (!linked && (eng.trim().length > max || tr.trim().length > max)) {
          showToast(`Card is too long. Max ${CardTextRules.maxRecommendedLength} characters.`);
          return false;
        }
        if (mode === 'add' && linked) this.addSheetWord(collectionID, eng, tr, frontSide);
        else if (mode === 'add') this.store.addWord(collectionID, eng, tr, frontSide);
        else if (linked) this.saveSheetWord(item, eng, tr, frontSide);
        else this.store.updateWord(item.id, eng, tr, frontSide);
      },
      onOpen: (body) => {
        body.querySelectorAll('#we-front-side button').forEach(btn => {
          btn.onclick = () => {
            frontSide = btn.dataset.value;
            body.querySelectorAll('#we-front-side button').forEach(b2 => b2.classList.toggle('active', b2 === btn));
          };
        });
      },
    });
  }
}
