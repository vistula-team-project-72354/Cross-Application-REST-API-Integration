/*
 * Kate Market — front-end.
 *
 * Talks only to this application's own backend:
 *   /api/products           our catalogue (CRUD)
 *   /api/external/products  the partner catalogue, already fetched and
 *                           normalised server-side
 *
 * The browser never calls the partner directly — the assignment requires the
 * external data to be retrieved by the backend.
 *
 * All text coming from the API (ours and especially the partner's) is inserted
 * with textContent, never innerHTML, so a product name cannot inject markup.
 */

'use strict';

const $ = (id) => document.getElementById(id);

const ui = {
  localStatus: $('local-status'),
  localList: $('local-list'),
  searchForm: $('search-form'),
  searchInput: $('search-input'),
  categoryList: $('category-list'),

  formDetails: $('form-details'),
  formSummary: $('form-summary'),
  form: $('product-form'),
  fieldId: $('field-id'),
  fieldName: $('field-name'),
  fieldCategory: $('field-category'),
  fieldPrice: $('field-price'),
  fieldStock: $('field-stock'),
  fieldDescription: $('field-description'),
  saveButton: $('save-button'),
  cancelEdit: $('cancel-edit'),
  formErrors: $('form-errors'),

  externalBadge: $('external-badge'),
  externalStatus: $('external-status'),
  externalSource: $('external-source'),
  externalList: $('external-list'),
  externalRefresh: $('external-refresh'),
  externalDiag: $('external-diag'),
  externalWarnings: $('external-warnings'),

  footerInfo: $('footer-info'),
};

/* ------------------------------------------------------------------ helpers */

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined && text !== null) node.textContent = String(text);
  return node;
}

function money(price, currency) {
  const amount = Number(price);
  const safe = Number.isFinite(amount) ? amount : 0;
  try {
    return new Intl.NumberFormat('en-GB', {
      style: 'currency',
      currency: /^[A-Z]{3}$/.test(currency) ? currency : 'EUR',
    }).format(safe);
  } catch {
    return `${safe.toFixed(2)} ${currency || 'EUR'}`;
  }
}

function timeAgo(isoString) {
  const then = Date.parse(isoString);
  if (Number.isNaN(then)) return isoString;

  const seconds = Math.max(0, Math.round((Date.now() - then) / 1000));
  if (seconds < 60) return `${seconds} s ago`;
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  return new Date(then).toLocaleString();
}

async function api(path, options) {
  const response = await fetch(path, options);

  if (response.status === 204) return null;

  let body = null;
  try {
    body = await response.json();
  } catch {
    /* empty or non-JSON body */
  }

  if (!response.ok) {
    const error = new Error(body?.message || `Request failed with HTTP ${response.status}`);
    error.status = response.status;
    error.details = body?.details;
    throw error;
  }
  return body;
}

/* ----------------------------------------------------------- product cards */

function productCard(product, kind) {
  const card = el('article', `card card-${kind}`);

  card.append(el('h3', 'card-name', product.name));

  const meta = el('div', 'card-meta');
  meta.append(el('span', 'chip', product.category || 'Uncategorised'));

  if (kind === 'external') {
    const supplier = product.supplierName || product.supplierId || 'external supplier';
    meta.append(el('span', 'chip chip-supplier', supplier));
  }

  const stock = Number(product.stock) || 0;
  meta.append(
    el('span', stock > 0 ? '' : 'out-of-stock', stock > 0 ? `${stock} in stock` : 'out of stock'),
  );
  card.append(meta);

  card.append(el('p', 'card-price', money(product.price, product.currency)));

  if (product.description) {
    card.append(el('p', 'card-desc', product.description));
  }

  if (kind === 'local') {
    const actions = el('div', 'card-actions');

    const edit = el('button', 'ghost', 'Edit');
    edit.type = 'button';
    edit.addEventListener('click', () => startEditing(product));

    const remove = el('button', 'danger', 'Delete');
    remove.type = 'button';
    remove.addEventListener('click', () => deleteProduct(product));

    actions.append(edit, remove);
    card.append(actions);
  }

  return card;
}

function renderCards(container, products, kind, emptyMessage) {
  container.replaceChildren();

  if (products.length === 0) {
    container.append(el('p', 'empty', emptyMessage));
    return;
  }
  for (const product of products) {
    container.append(productCard(product, kind));
  }
}

/* ------------------------------------------------------- our own catalogue */

let knownCategories = new Set();

async function loadLocalProducts() {
  const query = ui.searchInput.value.trim();
  const path = query ? `/api/products?name=${encodeURIComponent(query)}` : '/api/products';

  ui.localStatus.className = 'status';
  ui.localStatus.textContent = 'Loading…';

  try {
    const products = await api(path);

    renderCards(
      ui.localList,
      products,
      'local',
      query ? `No product of ours matches “${query}”.` : 'The catalogue is empty. Add the first product below.',
    );

    ui.localStatus.textContent = query
      ? `${products.length} of our products match “${query}”.`
      : `${products.length} products in our own database.`;

    if (!query) {
      knownCategories = new Set(products.map((p) => p.category).filter(Boolean));
      ui.categoryList.replaceChildren(
        ...[...knownCategories].sort().map((category) => {
          const option = document.createElement('option');
          option.value = category;
          return option;
        }),
      );
    }
  } catch (error) {
    ui.localStatus.className = 'status status-unavailable';
    ui.localStatus.textContent = `Could not load our products: ${error.message}`;
    renderCards(ui.localList, [], 'local', 'Our catalogue could not be loaded.');
  }
}

function payloadFromForm() {
  return {
    name: ui.fieldName.value.trim(),
    category: ui.fieldCategory.value.trim() || null,
    price: ui.fieldPrice.value.trim(),
    stock: ui.fieldStock.value.trim() === '' ? 0 : ui.fieldStock.value.trim(),
    description: ui.fieldDescription.value.trim() || null,
  };
}

function resetForm() {
  ui.form.reset();
  ui.fieldId.value = '';
  ui.fieldStock.value = '0';
  ui.formErrors.textContent = '';
  ui.saveButton.textContent = 'Save product';
  ui.formSummary.textContent = 'Add a product';
  ui.cancelEdit.hidden = true;
}

function startEditing(product) {
  ui.fieldId.value = product.id;
  ui.fieldName.value = product.name;
  ui.fieldCategory.value = product.category ?? '';
  ui.fieldPrice.value = product.price;
  ui.fieldStock.value = product.stock;
  ui.fieldDescription.value = product.description ?? '';

  ui.formErrors.textContent = '';
  ui.saveButton.textContent = 'Update product';
  ui.formSummary.textContent = `Editing: ${product.name}`;
  ui.cancelEdit.hidden = false;
  ui.formDetails.open = true;
  ui.formDetails.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  ui.fieldName.focus();
}

async function submitForm(event) {
  event.preventDefault();
  ui.formErrors.textContent = '';

  const id = ui.fieldId.value;
  const editing = id !== '';
  ui.saveButton.disabled = true;

  try {
    await api(editing ? `/api/products/${id}` : '/api/products', {
      method: editing ? 'PUT' : 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payloadFromForm()),
    });

    resetForm();
    ui.formDetails.open = false;
    await loadLocalProducts();
  } catch (error) {
    const lines = Array.isArray(error.details)
      ? error.details.map((detail) => `• ${detail.message}`)
      : [error.message];
    ui.formErrors.textContent = lines.join('\n');
  } finally {
    ui.saveButton.disabled = false;
  }
}

async function deleteProduct(product) {
  if (!window.confirm(`Delete “${product.name}” from our catalogue?`)) return;

  try {
    await api(`/api/products/${product.id}`, { method: 'DELETE' });
    await loadLocalProducts();
  } catch (error) {
    ui.localStatus.className = 'status status-unavailable';
    ui.localStatus.textContent = `Could not delete the product: ${error.message}`;
  }
}

/* -------------------------------------------------- partner (external) data */

const EXTERNAL_STATE_TEXT = {
  live: 'live',
  cached: 'cached copy',
  unavailable: 'unavailable',
};

async function loadExternalProducts() {
  ui.externalBadge.className = 'badge badge-checking';
  ui.externalBadge.textContent = 'checking…';
  ui.externalStatus.className = 'status';
  ui.externalStatus.textContent = 'Calling the partner API…';
  ui.externalRefresh.disabled = true;

  try {
    const result = await api('/api/external/products');
    const partnerName = result.partner?.appName || 'External supplier';
    const partnerId = result.partner?.studentId ? ` (student ${result.partner.studentId})` : '';

    ui.externalBadge.className = `badge badge-${result.state}`;
    ui.externalBadge.textContent = EXTERNAL_STATE_TEXT[result.state] ?? result.state;

    ui.externalSource.replaceChildren(
      el('span', null, 'Source: '),
      el('strong', null, `${partnerName}${partnerId}`),
      el(
        'span',
        null,
        ' — retrieved by this application’s backend from the partner’s REST API. ' +
          'This application never touches the partner’s database.',
      ),
    );

    if (result.state === 'live') {
      ui.externalStatus.className = 'status';
      ui.externalStatus.textContent =
        `${result.count} products received from the partner API just now.` +
        (result.skipped ? ` ${result.skipped} item(s) skipped as invalid.` : '');
    } else if (result.state === 'cached') {
      ui.externalStatus.className = 'status status-cached';
      ui.externalStatus.textContent =
        `The partner API is unreachable (${result.error}). ` +
        `Showing the last successful copy, retrieved ${timeAgo(result.fetchedAt)}. ` +
        `Our own products above are unaffected.`;
    } else {
      ui.externalStatus.className = 'status status-unavailable';
      ui.externalStatus.textContent =
        `The partner API is unreachable (${result.error}) and no earlier copy is stored yet. ` +
        `Our own products above are unaffected.`;
    }

    renderCards(
      ui.externalList,
      result.products,
      'external',
      result.state === 'live'
        ? 'The partner answered, but their catalogue is empty.'
        : 'No external products to show while the partner API is unreachable.',
    );

    const warnings = Array.isArray(result.warnings) ? result.warnings : [];
    ui.externalDiag.hidden = warnings.length === 0;
    ui.externalWarnings.replaceChildren(...warnings.map((warning) => el('li', null, warning)));
  } catch (error) {
    // Our own backend failed — not the partner.
    ui.externalBadge.className = 'badge badge-unavailable';
    ui.externalBadge.textContent = 'error';
    ui.externalStatus.className = 'status status-unavailable';
    ui.externalStatus.textContent = `Could not reach our own backend: ${error.message}`;
    renderCards(ui.externalList, [], 'external', 'No external products to show.');
  } finally {
    ui.externalRefresh.disabled = false;
  }
}

/* ------------------------------------------------------------------ startup */

async function loadFooterInfo() {
  try {
    const info = await api('/api/info');
    ui.footerInfo.textContent =
      `${info.appName} v${info.version} · student ${info.studentId} · ` +
      `partner ${info.partnerStudentId} · ${info.technology} · ` +
      `API contract v${info.contractVersion} · ` +
      `partner URL ${info.partnerApiConfigured ? 'configured' : 'not configured yet'}`;
  } catch {
    ui.footerInfo.textContent = '';
  }
}

ui.searchForm.addEventListener('submit', (event) => {
  event.preventDefault();
  loadLocalProducts();
});

ui.searchForm.addEventListener('reset', () => {
  // the reset happens after this handler, so defer the reload
  setTimeout(loadLocalProducts, 0);
});

ui.form.addEventListener('submit', submitForm);
ui.cancelEdit.addEventListener('click', resetForm);
ui.externalRefresh.addEventListener('click', loadExternalProducts);

// The two sections load independently on purpose: a slow or dead partner API
// must not delay our own catalogue.
loadLocalProducts();
loadExternalProducts();
loadFooterInfo();
