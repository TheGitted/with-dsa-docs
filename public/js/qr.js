const QR_SIZE = 37;
const DATA_CODEWORDS = 108;
const ERROR_CORRECTION_CODEWORDS = 26;
const MAX_BYTE_LENGTH = 106;
const QUIET_ZONE = 4;
const MODULE_SCALE = 4;

function multiplyInField(left, right) {
  let product = 0;
  let multiplicand = left;
  let multiplier = right;

  while (multiplier !== 0) {
    if ((multiplier & 1) !== 0) {
      product ^= multiplicand;
    }

    multiplicand <<= 1;

    if ((multiplicand & 0x100) !== 0) {
      multiplicand ^= 0x11d;
    }

    multiplier >>>= 1;
  }

  return product;
}

function multiplyPolynomials(left, right) {
  const result = Array(left.length + right.length - 1).fill(0);

  for (let leftIndex = 0; leftIndex < left.length; leftIndex += 1) {
    for (let rightIndex = 0; rightIndex < right.length; rightIndex += 1) {
      result[leftIndex + rightIndex] ^= multiplyInField(left[leftIndex], right[rightIndex]);
    }
  }

  return result;
}

function errorCorrection(data) {
  let generator = [1];
  let root = 1;

  for (let index = 0; index < ERROR_CORRECTION_CODEWORDS; index += 1) {
    generator = multiplyPolynomials(generator, [1, root]);
    root = multiplyInField(root, 2);
  }

  const remainder = Array(ERROR_CORRECTION_CODEWORDS).fill(0);

  for (const byte of data) {
    const factor = byte ^ remainder.shift();
    remainder.push(0);

    for (let index = 0; index < ERROR_CORRECTION_CODEWORDS; index += 1) {
      remainder[index] ^= multiplyInField(generator[index + 1], factor);
    }
  }

  return remainder;
}

function makeDataCodewords(bytes) {
  if (bytes.length > MAX_BYTE_LENGTH) {
    throw new RangeError(`QR input exceeds ${MAX_BYTE_LENGTH} bytes`);
  }

  const bits = [];

  function appendBits(value, length) {
    for (let index = length - 1; index >= 0; index -= 1) {
      bits.push((value >>> index) & 1);
    }
  }

  appendBits(0b0100, 4);
  appendBits(bytes.length, 8);

  for (const byte of bytes) {
    appendBits(byte, 8);
  }

  const capacityBits = DATA_CODEWORDS * 8;
  appendBits(0, Math.min(4, capacityBits - bits.length));

  while (bits.length % 8 !== 0) {
    bits.push(0);
  }

  const data = [];

  for (let offset = 0; offset < bits.length; offset += 8) {
    data.push(bits.slice(offset, offset + 8).reduce((value, bit) => (value << 1) | bit, 0));
  }

  for (let pad = 0; data.length < DATA_CODEWORDS; pad += 1) {
    data.push(pad % 2 === 0 ? 0xec : 0x11);
  }

  return data;
}

function drawFunctionModule(matrix, isFunction, x, y, dark) {
  if (x >= 0 && x < QR_SIZE && y >= 0 && y < QR_SIZE) {
    matrix[y][x] = dark;
    isFunction[y][x] = true;
  }
}

function drawFinder(matrix, isFunction, centerX, centerY) {
  for (let dy = -1; dy <= 7; dy += 1) {
    for (let dx = -1; dx <= 7; dx += 1) {
      const distance = Math.max(Math.abs(dx - 3), Math.abs(dy - 3));
      drawFunctionModule(
        matrix,
        isFunction,
        centerX + dx,
        centerY + dy,
        distance !== 2 && dx >= 0 && dx <= 6 && dy >= 0 && dy <= 6
      );
    }
  }
}

function drawAlignment(matrix, isFunction, centerX, centerY) {
  for (let dy = -2; dy <= 2; dy += 1) {
    for (let dx = -2; dx <= 2; dx += 1) {
      drawFunctionModule(
        matrix,
        isFunction,
        centerX + dx,
        centerY + dy,
        Math.max(Math.abs(dx), Math.abs(dy)) !== 1
      );
    }
  }
}

function calculateFormatBits(mask) {
  const data = (0b01 << 3) | mask;
  let remainder = data << 10;

  for (let bit = 14; bit >= 10; bit -= 1) {
    if (((remainder >>> bit) & 1) !== 0) {
      remainder ^= 0x537 << (bit - 10);
    }
  }

  return ((data << 10) | remainder) ^ 0x5412;
}

function drawFormatBits(matrix, isFunction, mask) {
  const bits = calculateFormatBits(mask);
  const set = (x, y, index) => {
    drawFunctionModule(matrix, isFunction, x, y, ((bits >>> index) & 1) !== 0);
  };

  for (let index = 0; index <= 5; index += 1) {
    set(8, index, index);
  }

  set(8, 7, 6);
  set(8, 8, 7);
  set(7, 8, 8);

  for (let index = 9; index < 15; index += 1) {
    set(14 - index, 8, index);
  }

  for (let index = 0; index < 8; index += 1) {
    set(QR_SIZE - 1 - index, 8, index);
  }

  for (let index = 8; index < 15; index += 1) {
    set(8, QR_SIZE - 15 + index, index);
  }

  drawFunctionModule(matrix, isFunction, 8, QR_SIZE - 8, true);
}

function drawCodewords(matrix, isFunction, codewords) {
  let bitIndex = 0;
  let upward = true;

  for (let right = QR_SIZE - 1; right >= 1; right -= 2) {
    if (right === 6) {
      right = 5;
    }

    for (let vertical = 0; vertical < QR_SIZE; vertical += 1) {
      const y = upward ? QR_SIZE - 1 - vertical : vertical;

      for (let offset = 0; offset < 2; offset += 1) {
        const x = right - offset;

        if (isFunction[y][x]) {
          continue;
        }

        const bit = bitIndex < codewords.length * 8
          ? ((codewords[bitIndex >>> 3] >>> (7 - (bitIndex & 7))) & 1) !== 0
          : false;
        matrix[y][x] = bit !== ((x + y) % 2 === 0);
        bitIndex += 1;
      }
    }

    upward = !upward;
  }
}

export function encodeQrMatrix(value) {
  if (typeof value !== 'string') {
    throw new TypeError('QR input must be a string');
  }

  const bytes = new TextEncoder().encode(value);
  const data = makeDataCodewords(bytes);
  const codewords = [...data, ...errorCorrection(data)];
  const matrix = Array.from({ length: QR_SIZE }, () => Array(QR_SIZE).fill(false));
  const isFunction = Array.from({ length: QR_SIZE }, () => Array(QR_SIZE).fill(false));

  drawFinder(matrix, isFunction, 0, 0);
  drawFinder(matrix, isFunction, QR_SIZE - 7, 0);
  drawFinder(matrix, isFunction, 0, QR_SIZE - 7);

  for (let index = 8; index < QR_SIZE - 8; index += 1) {
    const dark = index % 2 === 0;
    drawFunctionModule(matrix, isFunction, 6, index, dark);
    drawFunctionModule(matrix, isFunction, index, 6, dark);
  }

  drawAlignment(matrix, isFunction, QR_SIZE - 7, QR_SIZE - 7);
  drawFormatBits(matrix, isFunction, 0);
  drawCodewords(matrix, isFunction, codewords);
  return matrix;
}

export function renderQr(canvas, value) {
  if (!canvas || typeof canvas.getContext !== 'function') {
    throw new TypeError('A canvas element is required');
  }

  const matrix = encodeQrMatrix(value);
  const moduleCount = matrix.length + QUIET_ZONE * 2;
  const size = moduleCount * MODULE_SCALE;
  const context = canvas.getContext('2d');

  if (!context) {
    throw new Error('Canvas 2D context is unavailable');
  }

  canvas.width = size;
  canvas.height = size;
  context.fillStyle = '#fff';
  context.fillRect(0, 0, size, size);
  context.fillStyle = '#000';

  for (let y = 0; y < matrix.length; y += 1) {
    for (let x = 0; x < matrix.length; x += 1) {
      if (matrix[y][x]) {
        context.fillRect(
          (x + QUIET_ZONE) * MODULE_SCALE,
          (y + QUIET_ZONE) * MODULE_SCALE,
          MODULE_SCALE,
          MODULE_SCALE
        );
      }
    }
  }
}
