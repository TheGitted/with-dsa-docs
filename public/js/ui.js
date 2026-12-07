const PROPERTY_NAMES = new Map([
  ['className', 'className'],
  ['htmlFor', 'htmlFor'],
  ['tabIndex', 'tabIndex'],
  ['readOnly', 'readOnly']
]);

const BOOLEAN_PROPERTIES = new Set([
  'checked',
  'disabled',
  'multiple',
  'required',
  'selected'
]);

function append(parent, child) {
  if (child === null || child === undefined || child === false) {
    return;
  }

  if (Array.isArray(child)) {
    child.forEach((item) => append(parent, item));
    return;
  }

  if (child instanceof Node) {
    parent.append(child);
    return;
  }

  parent.append(document.createTextNode(String(child)));
}

export function el(tag, props = {}, children = []) {
  const element = document.createElement(tag);

  for (const [key, value] of Object.entries(props)) {
    if (value === undefined || value === null) {
      continue;
    }

    if (key === 'textContent') {
      element.textContent = String(value);
    } else if (key.startsWith('on') && typeof value === 'function') {
      element.addEventListener(key.slice(2).toLowerCase(), value);
    } else if (BOOLEAN_PROPERTIES.has(key)) {
      element[key] = Boolean(value);
    } else if (PROPERTY_NAMES.has(key)) {
      element[PROPERTY_NAMES.get(key)] = value;
    } else if (key === 'value' && 'value' in element) {
      element.value = String(value);
    } else {
      element.setAttribute(key, String(value));
    }
  }

  append(element, children);
  return element;
}

export function formatPrice(cents) {
  if (!Number.isSafeInteger(cents) || cents < 0) {
    throw new TypeError('Price must be a non-negative whole number of cents');
  }

  const naira = cents / 100;
  const fractionDigits = cents % 100 === 0 ? 0 : 2;
  const formatted = new Intl.NumberFormat('en-NG', {
    minimumFractionDigits: fractionDigits,
    maximumFractionDigits: 2
  }).format(naira);

  return `₦${formatted}`;
}

export function formatEventDate(value) {
  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return 'Date to be announced';
  }

  return new Intl.DateTimeFormat('en-NG', {
    weekday: 'short',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC'
  }).format(date);
}
