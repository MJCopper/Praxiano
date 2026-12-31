import { featureCount, lessonFeatures, windowSize } from './lessonFeatures'

type Model = { hidden: number; features: number; window: number; weights: Record<string, number[]> }
const sigmoid = (x: number) => 1 / (1 + Math.exp(-x))

// PyTorch's reset-after GRU uses reset/update/new gate order. The last
// window is zero padded on both platforms, including for the reverse pass.
export function lessonReader(model: Model) {
  const size = model.hidden
  if (model.features !== featureCount || model.window !== windowSize)
    throw Error('Lesson model feature mismatch')
  const tensor = (name: string, count: number) => {
    const values = model.weights[name]
    if (values?.length !== count || !values.every(Number.isFinite))
      throw Error('Invalid lesson weights ' + name)
    return Float32Array.from(values)
  }
  const head = tensor('head.weight', size * 2)
  const bias = tensor('head.bias', 1)[0]
  const directions = ['', '_reverse'].map((suffix, index) => ({
    input: tensor('gru.weight_ih_l0' + suffix, 3 * size * featureCount),
    recurrent: tensor('gru.weight_hh_l0' + suffix, 3 * size * size),
    bi: tensor('gru.bias_ih_l0' + suffix, 3 * size),
    bh: tensor('gru.bias_hh_l0' + suffix, 3 * size),
    index,
  }))
  return (input: Parameters<typeof lessonFeatures>[0]) => {
    const { notes, rows } = lessonFeatures(input)
    const scores = new Float64Array(notes.length).fill(bias)
    const hidden = new Float32Array(size),
      gates = new Float32Array(size * 3)
    const result = new Float32Array(notes.length)
    for (let start = 0; start < notes.length; start += windowSize) {
      for (const d of directions) {
        hidden.fill(0)
        // Forward padding has no outputs. Reverse padding affects real notes.
        const steps = d.index ? windowSize : Math.min(windowSize, notes.length - start)
        for (let t = 0; t < steps; t++) {
          const i = start + (d.index ? windowSize - 1 - t : t)
          const row = rows[i]
          for (let j = 0; j < size * 3; j++) {
            let x = d.bi[j],
              h = d.bh[j]
            if (row) for (let k = 0; k < featureCount; k++) x += d.input[j * featureCount + k] * row[k]
            for (let k = 0; k < size; k++) h += d.recurrent[j * size + k] * hidden[k]
            gates[j] = j < size * 2 ? sigmoid(x + h) : Math.tanh(x + gates[j - 2 * size] * h)
          }
          let sum = 0
          for (let k = 0; k < size; k++) {
            const z = gates[size + k]
            hidden[k] = z * hidden[k] + (1 - z) * gates[2 * size + k]
            sum += head[d.index * size + k] * hidden[k]
          }
          if (row) scores[i] += sum
        }
      }
    }
    notes.forEach((n, i) => {
      result[n.i] = sigmoid(scores[i])
    })
    return result
  }
}
