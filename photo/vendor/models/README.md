# AI models of Photo Studio

| File | Model | Source | Licence |
| --- | --- | --- | --- |
| `isnet-general-use-q8.onnx` | IS-Net general use, background removal | [xuebinqin/DIS](https://github.com/xuebinqin/DIS), ONNX file from the [rembg](https://github.com/danielgatis/rembg) release `v0.0.0` | Apache-2.0 |
| `migan-512-q8.onnx` | MI-GAN 512 (Places2), object removal | [Picsart-AI-Research/MI-GAN](https://github.com/Picsart-AI-Research/MI-GAN), traced file from the [Sanster/models](https://github.com/Sanster/models) release | MIT |

## What was changed

Only the storage of the weights: convolution weights are saved as 8-bit integers per channel and turned back into
32-bit floats by a `DequantizeLinear` node when the model loads. The calculation itself still runs in floats, so both
WebGPU and WebAssembly can run it. IS-Net went from 179 MB to 47 MB; the mean difference of the mask on 12 test photos was
at most 0.004 (0 to 1). MI-GAN was exported from TorchScript to ONNX with PyTorch 2.8 first.

## Input and output

- IS-Net: `1 × 3 × 1024 × 1024`, colour / brightest value − 0.5. Output: mask, scaled to 0 to 1 by its own minimum and maximum.
- MI-GAN: `1 × 4 × 512 × 512`: known (1 or 0) − 0.5, then colour (−1 to 1) × known. Output: colour −1 to 1.
