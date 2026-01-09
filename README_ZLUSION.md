# Zlusion: The Imposter-Rotation Library

Zlusion is a lightweight, engine-agnostic library for creating the illusion of 3D rotation using 2D sprites. It uses a "Data Texture" created from a source image to perform spherical mapping and pixel displacement in a fragment shader.

## Features

-   **Portable**: Works with Vanilla WebGL, Three.js, Babylon.js, PixiJS, etc.
-   **Performance**: Zero runtime CPU cost for rotation. Pre-computed analysis.
-   **Modes**:
    -   `LOOP`: Continuous rotation (for spinning asteroids, wheels).
    -   `PINGPONG`: Oscillating rotation (for biological pulses, non-tiling assets).
    -   `CLAMP`: One-shot animation.

## Installation

Copy the `src/lib` folder to your project:

-   `src/lib/Zlusion.js` (Analysis)
-   `src/lib/ZlusionShader.js` (Shader Chunks)

## Usage

### 1. Analyze the Image (CPU)

Before rendering, you must analyze your sprite to generate the "Data Texture".

```javascript
import { Zlusion } from './lib/Zlusion.js';

// ... load your image ...
const analysis = Zlusion.analyze(myImage, { stripWidth: 1 });

// Upload to GPU (Helper or manual)
const dataTexture = analysis.uploadToTexture(gl);
```

### 2. Inject Shader Chunks (GLSL)

Zlusion provides GLSL chunks to keep your shader clean.

```javascript
import { ZlusionShader } from './lib/ZlusionShader.js';

const myFragmentShader = `
    varying vec2 v_uv;
    uniform sampler2D u_albedo;
    
    // Inject Zlusion functions
    ${ZlusionShader.fragment}

    void main() {
        // Get the deformed UVs
        ZlusionResult res = zlusion_compute(v_uv);
        
        if (res.discardPixel) discard;
        
        gl_FragColor = texture2D(u_albedo, res.uv);
    }
`;
```

### 3. Set Uniforms

Pass the required uniforms to your shader:

| Uniform | Type | Description |
| :--- | :--- | :--- |
| `u_data` | `sampler2D` | The texture created by `Zlusion.analyze()` |
| `u_albedo` | `sampler2D` | The original sprite texture |
| `u_angle` | `float` | Current rotation angle (0.0 to 1.0 = full rotation) |
| `u_imageWidth` | `float` | Width of the sprite in pixels (e.g. 512.0) |
| `u_stripWidth` | `float` | Width of analysis strips (match analysis config) |
| `u_warpCol` | `float` | (Optional) Warp factor (Default 1.0) |
| `u_mirror` | `float` | (Optional) Mirror/Wobble factor (0.0 to 1.0) |
| `u_loopMode` | `int` | `0`=Loop, `1`=PingPong, `2`=Clamp |

## Example

See `portable-demo.html` for a complete Vanilla WebGL implementation.
