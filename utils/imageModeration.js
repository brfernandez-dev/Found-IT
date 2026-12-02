const path = require('path');
const sharp = require('sharp');
const ort = require('onnxruntime-node');

const MODEL_PATH = path.join(
  __dirname,
  '..',
  'models',
  'image-safety-classifier-xs.onnx',
);
const IMAGE_SIZE = 224;
const PIXELS = IMAGE_SIZE * IMAGE_SIZE;
const NSFL_SCORE_INDEX = 0;
const NSFW_SCORE_INDEX = 1;
const FLAG_CONFIDENCE_THRESHOLD = 0.7;
let sessionPromise;

function getSession() {
  if (!sessionPromise) {
    sessionPromise = ort.InferenceSession.create(MODEL_PATH, {
      executionProviders: ['cpu'],
    }).catch((err) => {
      sessionPromise = null;
      throw err;
    });
  }
  return sessionPromise;
}

async function classifyImage(filePath) {
  const { data, info } = await sharp(filePath, {
    limitInputPixels: 40000000,
  })
    .rotate()
    .resize(IMAGE_SIZE, IMAGE_SIZE, { fit: 'fill' })
    .toColourspace('srgb')
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  if (
    info.width !== IMAGE_SIZE ||
    info.height !== IMAGE_SIZE ||
    info.channels !== 3
  ) {
    throw new Error('Image preprocessing produced an unsupported input shape.');
  }

  const inputData = new Float32Array(PIXELS * 3);
  for (let pixel = 0; pixel < PIXELS; pixel += 1) {
    const source = pixel * 3;
    inputData[pixel] = data[source];
    inputData[PIXELS + pixel] = data[source + 1];
    inputData[PIXELS * 2 + pixel] = data[source + 2];
  }

  const session = await getSession();
  const inputName = session.inputNames[0];
  const outputName = session.outputNames[0];
  if (!inputName || !outputName) {
    throw new Error('The local image safety model has no usable inputs or outputs.');
  }

  const outputs = await session.run({
    [inputName]: new ort.Tensor('float32', inputData, [
      1,
      3,
      IMAGE_SIZE,
      IMAGE_SIZE,
    ]),
  });
  const scores = outputs[outputName] && outputs[outputName].data;

  if (
    !scores ||
    scores.length !== 3 ||
    Array.from(scores).some((score) => !Number.isFinite(score))
  ) {
    throw new Error('The local image safety model returned invalid scores.');
  }

  return (
    scores[NSFL_SCORE_INDEX] >= FLAG_CONFIDENCE_THRESHOLD ||
    scores[NSFW_SCORE_INDEX] >= FLAG_CONFIDENCE_THRESHOLD
  );
}

module.exports = { classifyImage };
