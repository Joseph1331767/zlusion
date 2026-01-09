# Zlusion: High-Fidelity Imposter Rotation

Zlusion is a professional-grade, lightweight library for creating the illusion of 3D rotation using 2D sprites. It excels at rotating irregular, asymmetric assets (like asteroids or organic forms) with perfect physical fidelity.

## ✨ Key Features (Stable v2)

-   **Local-Center Mapping**: Eliminates rotation seams and "speed creases" by treating each vertical strip as a locally symmetric cylinder.
-   **Dual-Horizon Physics**: Correctly handles asymmetric silhouettes. Both top and bottom edges hit the "horizon" (zero velocity) exactly at the boundary.
-   **Stable Geometry Distortion**: Decouples silhouette mapping from surface "lumpiness." Surface distortion is achieved through internal flow perturbation and normal refinement, preventing pole streaks.
-   **Normalized Linear Flow**: Ensures consistent texel speed across the surface, regardless of asset asymmetry.
-   **Box-Filtered Averaging**: CPU-side analysis that averages geometric data per strip to eliminate jitter and aliasing during rotation.

## 🚀 Quick Start

### 1. Analysis (CPU)
Run the analysis once per asset to generate a description of its silhouette and volume.

```javascript
import { Zlusion } from './src/lib/Zlusion.js';

const analysis = Zlusion.analyze(imageElement, { 
    stripWidth: 4,     // Accuracy vs Data size
    centerOnGravity: true 
});

// Upload description as a Float32 texture
const dataTexture = analysis.uploadToTexture(gl);
```

### 2. Rendering (GPU)
Inject the Zlusion shader chunks into your own fragment shader.

```glsl
uniform sampler2D u_albedo;
${ZlusionShader.fragment}

void main() {
    // Compute the 3D-warped UVs
    ZlusionResult res = zlusion_compute(v_uv);
    
    if (res.discardPixel) discard;
    
    vec4 color = texture2D(u_albedo, res.uv);
    gl_FragColor = color;
}
```

## 🛠 Project Structure

-   `/src/lib`: Core library files (Zlusion.js, ZlusionShader.js).
-   `/src/AsteroidRenderer.js`: A modular WebGL renderer for easy integration.
-   `portable-demo.html`: A standalone, responsive viewer with interactive inspector and technical debug maps.

## 📖 Advanced Concepts

### Horizon Restoration
Unlike simple warping, Zlusion ensures that linear speed at the silhouette boundary always reaches zero. This eliminates the "racing edges" common in imposter techniques and allows for convincing 3D "rolls" into the Z-plane.

### Cubic Handshake
The library uses a smooth blending window for asymmetric strips, ensuring the velocity gradient is continuous across the rotation axis.

---

*Handcrafted for performance and visual excellence.*
