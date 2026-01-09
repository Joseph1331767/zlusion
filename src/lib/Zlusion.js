/**
 * Zlusion.js
 * 
 * The CPU-side analyst for the Zlusion Imposter-Rotation shader.
 * This class processes an input image and generates the "Data Texture" required
 * by the shader to perform correct spherical volume lookups.
 */

export class Zlusion {
    /**
     * Analyzes an image and returns the data buffer needed for the Zlusion shader.
     * 
     * @param {HTMLImageElement|HTMLCanvasElement} imageSource - The source image to analyze.
     * @param {Object} options - Configuration options.
     * @param {number} [options.stripWidth=1] - Width of each vertical analysis strip in pixels.
     * @param {number} [options.alphaThreshold=5] - Alpha value (0-255) to consider a pixel "opaque".
     * @returns {Object} { width, height, data } - Texture data ready for WebGL (Float32Array).
     */
    static analyze(imageSource, options = {}) {
        const stripWidth = options.stripWidth || 1;
        const alphaThreshold = options.alphaThreshold || 5;
        const rotationAngle = options.rotationAngle || 0; // Degrees
        const centerOnGravity = options.centerOnGravity !== undefined ? options.centerOnGravity : false;

        // 1. Prepare Image Data (Handle Rotation)
        let width = imageSource.width;
        let height = imageSource.height;
        let ctx;

        if (Math.abs(rotationAngle) > 0.1) {
            const rad = rotationAngle * Math.PI / 180;
            const smooth = options.smoothRotation !== undefined ? options.smoothRotation : true;

            // Keep original dimensions to avoid resizing/hysteresis
            const tempCanvas = document.createElement('canvas');
            tempCanvas.width = width;
            tempCanvas.height = height;
            ctx = tempCanvas.getContext('2d');

            ctx.imageSmoothingEnabled = smooth;
            if (smooth) ctx.imageSmoothingQuality = 'high';

            ctx.translate(width / 2, height / 2);
            ctx.rotate(rad);
            ctx.drawImage(imageSource, -width / 2, -height / 2);
        } else {
            const tempCanvas = document.createElement('canvas');
            tempCanvas.width = width;
            tempCanvas.height = height;
            ctx = tempCanvas.getContext('2d');
            ctx.drawImage(imageSource, 0, 0);
        }

        // We probably only want to analyze at the resolution of the strips
        // But for exactness, let's analyze every pixel column then downsample if needed.
        // For now, simpler: One output pixel per Image Pixel Width (1:1 mapping).
        // If the user wants 4px wide strips, they should set the shader uniform u_stripWidth to 4.
        // We still generate a data map that is 1px wide per image column for maximum precision.

        const imgData = ctx.getImageData(0, 0, width, height);
        const pixels = imgData.data;

        // Output Buffer: 4 floats per column (R, G, B, A)
        // R: Top (0-1)
        // G: Height (0-1)
        // B: Bias (0-1)
        // A: Density/Speed (0-1)
        const colData = new Float32Array(width * 4);
        const globalCenter = height / 2;

        // CoM Accumulators
        let comSumY = 0;
        let comPixelCount = 0;

        for (let x = 0; x < width; x++) {
            let first = -1;
            let last = -1;
            let pixelCount = 0;
            let sumY = 0;

            let bestStart = -1;
            let bestEnd = -1;
            let maxSegHeight = 0;

            let currentStart = -1;

            // Loop to find the largest contiguous segment
            for (let y = 0; y < height; y++) {
                const alpha = pixels[(y * width + x) * 4 + 3];
                const isOpaque = alpha > alphaThreshold;

                if (isOpaque) {
                    if (currentStart === -1) currentStart = y;
                } else {
                    if (currentStart !== -1) {
                        // Segment ended
                        const h = y - currentStart;
                        if (h > maxSegHeight) {
                            maxSegHeight = h;
                            bestStart = currentStart;
                            bestEnd = y - 1;
                        }
                        currentStart = -1;
                    }
                }
            }
            // Check final segment if it goes to bottom
            if (currentStart !== -1) {
                const h = height - currentStart;
                if (h > maxSegHeight) {
                    maxSegHeight = h;
                    bestStart = currentStart;
                    bestEnd = height - 1;
                }
            }

            // Assign best segment found
            first = bestStart;
            last = bestEnd;

            // Recalculate pixelCount and sumY based on the BEST segment only
            if (first !== -1) {
                let segPixels = 0;
                sumY = 0;
                for (let y = first; y <= last; y++) {
                    const a = pixels[(y * width + x) * 4 + 3];
                    if (a > alphaThreshold) {
                        sumY += y;
                        segPixels++;
                    }
                }
                pixelCount = segPixels;

                // Add to Global CoM
                comSumY += sumY;
                comPixelCount += pixelCount;
            }

            const top = first === -1 ? 0 : first;
            const h = first === -1 ? 0 : (last - first + 1);

            // Temporarily store in colData for averaging pass
            colData[x * 4 + 0] = top;
            colData[x * 4 + 1] = h;
            colData[x * 4 + 2] = pixelCount;
            colData[x * 4 + 3] = sumY;
        }

        // --- NEW: Box-Filtered Strip Averaging ---
        // We group columns into strips of 'stripWidth' and average their top/height.
        // This ensures the 3D volume is stable and not jittery.
        for (let s = 0; s < width; s += stripWidth) {
            let avgTop = 0;
            let avgH = 0;
            let avgCount = 0;
            let avgSumY = 0;
            let validInStrip = 0;

            const end = Math.min(s + stripWidth, width);
            for (let x = s; x < end; x++) {
                if (colData[x * 4 + 1] > 0) {
                    avgTop += colData[x * 4 + 0];
                    avgH += colData[x * 4 + 1];
                    avgCount += colData[x * 4 + 2];
                    avgSumY += colData[x * 4 + 3];
                    validInStrip++;
                }
            }

            if (validInStrip > 0) {
                avgTop /= validInStrip;
                avgH /= validInStrip;
                // Write the average back to all columns in this strip
                for (let x = s; x < end; x++) {
                    colData[x * 4 + 0] = avgTop;
                    colData[x * 4 + 1] = avgH;
                    colData[x * 4 + 2] = avgCount / validInStrip;
                    colData[x * 4 + 3] = avgSumY / validInStrip;
                }
            }
        }

        // Second pass: Calculate mean height for Radial Deviation
        let totalHeight = 0;
        let validColumns = 0;
        for (let x = 0; x < width; x++) {
            if (colData[x * 4 + 1] > 0) {
                totalHeight += colData[x * 4 + 1];
                validColumns++;
            }
        }
        const meanHeight = validColumns > 0 ? totalHeight / validColumns : 1;

        for (let x = 0; x < width; x++) {
            const rawTop = colData[x * 4 + 0];
            const rawH = colData[x * 4 + 1];
            const pCount = colData[x * 4 + 2];
            const sY = colData[x * 4 + 3];

            if (rawH > 0) {
                const topNorm = rawTop / height;
                const heightNorm = rawH / height;
                const avgY = sY / pCount;
                const biasNorm = ((avgY - globalCenter) / height) + 0.5;

                // Radial Deviation: How much this strip's height deviates from the average.
                // 1.0 = Average, >1.0 = Lump/Bulge, <1.0 = Crater/Dip.
                // We map this to 0..1 where 0.5 is the neutral (meanHeight).
                // Range: 0.5x mean (0.0) to 1.5x mean (1.0)
                const radialRatio = rawH / meanHeight;
                const encodedDeviation = Math.max(0, Math.min(1, (radialRatio - 1.0) * 1.0 + 0.5));

                colData[x * 4 + 0] = topNorm;
                colData[x * 4 + 1] = heightNorm;
                colData[x * 4 + 2] = biasNorm;
                colData[x * 4 + 3] = encodedDeviation;
            } else {
                colData[x * 4 + 0] = 0;
                colData[x * 4 + 1] = 0;
                colData[x * 4 + 2] = 0.5;
                colData[x * 4 + 3] = 0.5;
            }
        }

        let globalMaxRadius = 0;
        for (let x = 0; x < width; x++) {
            if (colData[x * 4 + 1] > 0) {
                const rawTop = colData[x * 4 + 0] * height;
                const rawH = colData[x * 4 + 1] * height;
                const distTop = Math.abs(rawTop - globalCenter);
                const distBot = Math.abs((rawTop + rawH) - globalCenter);
                globalMaxRadius = Math.max(globalMaxRadius, distTop, distBot);
            }
        }
        const globalMaxRadiusNorm = globalMaxRadius / height;

        let centerOffset = 0;
        if (centerOnGravity && comPixelCount > 0) {
            const globalCoM = comSumY / comPixelCount;
            centerOffset = -1.0 * (globalCoM - globalCenter) / height;
        }

        return {
            width: width,
            height: height,
            data: colData,
            centerOffset: centerOffset,
            globalMaxRadius: globalMaxRadiusNorm,
            imageBitmap: ctx.canvas,

            // Helper to upload to GL
            uploadToTexture: (gl) => {
                const tex = gl.createTexture();
                gl.bindTexture(gl.TEXTURE_2D, tex);

                // Try to use Float Textures for precision
                const ext = gl.getExtension('OES_texture_float');

                if (ext) {
                    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, width, 1, 0, gl.RGBA, gl.FLOAT, colData);
                } else {
                    console.warn("Zlusion: OES_texture_float not supported. Falling back to UNSIGNED_BYTE (lower precision).");

                    // Convert Float data (0-1) to Bytes (0-255)
                    const byteData = new Uint8Array(width * 4);
                    for (let i = 0; i < byteData.length; i++) {
                        byteData[i] = Math.floor(colData[i] * 255);
                    }
                    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, width, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, byteData);
                }

                gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
                gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
                gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
                gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
                return tex;
            }
        };
    }
}
