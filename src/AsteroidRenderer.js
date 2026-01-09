
export class AsteroidRenderer {
    constructor(canvas) {
        this.canvas = canvas;
        this.gl = canvas.getContext('webgl', { alpha: true });
        this.program = null;
        this.albedoTexture = null;
        this.dataTexture = null;
        this.imageWidth = 0;
        this.imageHeight = 0;
        this.state = {
            angle: 0,
            stripWidth: 1,
            warpFactor: 1.0,
            mirrorShift: 1.0,
            debug: false,
            showAxis: false
        };
        this.ready = false;

        this.locs = {};
        this.buffers = {};
    }

    async init() {
        await this.loadShaders();
        this.initBuffers();
    }

    async loadShaders() {
        const vsRes = await fetch('./src/shaders/asteroid.vert');
        const vsSource = await vsRes.text();
        const fsRes = await fetch('./src/shaders/asteroid.frag');
        const fsSource = await fsRes.text();

        const vs = this.gl.createShader(this.gl.VERTEX_SHADER);
        this.gl.shaderSource(vs, vsSource);
        this.gl.compileShader(vs);
        if (!this.gl.getShaderParameter(vs, this.gl.COMPILE_STATUS)) {
            console.error(this.gl.getShaderInfoLog(vs));
        }

        const fs = this.gl.createShader(this.gl.FRAGMENT_SHADER);
        this.gl.shaderSource(fs, fsSource);
        this.gl.compileShader(fs);
        if (!this.gl.getShaderParameter(fs, this.gl.COMPILE_STATUS)) {
            console.error(this.gl.getShaderInfoLog(fs));
        }

        this.program = this.gl.createProgram();
        this.gl.attachShader(this.program, vs);
        this.gl.attachShader(this.program, fs);
        this.gl.linkProgram(this.program);

        if (!this.gl.getProgramParameter(this.program, this.gl.LINK_STATUS)) {
            console.error(this.gl.getProgramInfoLog(this.program));
        }

        this.gl.useProgram(this.program);

        this.locs = {
            pos: this.gl.getAttribLocation(this.program, 'a_position'),
            uv: this.gl.getAttribLocation(this.program, 'a_texCoord'),
            albedo: this.gl.getUniformLocation(this.program, 'u_albedo'),
            data: this.gl.getUniformLocation(this.program, 'u_data'),
            angle: this.gl.getUniformLocation(this.program, 'u_angle'),
            imgWidth: this.gl.getUniformLocation(this.program, 'u_imgWidth'),
            stripW: this.gl.getUniformLocation(this.program, 'u_stripW'),
            warp: this.gl.getUniformLocation(this.program, 'u_warp'),
            mirror: this.gl.getUniformLocation(this.program, 'u_mirror'),
            debug: this.gl.getUniformLocation(this.program, 'u_debug'),
            showAxis: this.gl.getUniformLocation(this.program, 'u_showAxis'),
            useProfiles: this.gl.getUniformLocation(this.program, 'u_useProfiles'),
            globalMaxRadius: this.gl.getUniformLocation(this.program, 'u_globalMaxRadius')
        };
    }

    initBuffers() {
        const gl = this.gl;
        this.buffers.quad = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, this.buffers.quad);
        gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]), gl.STATIC_DRAW);

        this.buffers.uv = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, this.buffers.uv);
        gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 1, 1, 1, 0, 0, 0, 0, 1, 1, 1, 0]), gl.STATIC_DRAW);
    }

    setParams(params) {
        Object.assign(this.state, params);
        if (this.ready) this.render();
    }

    loadAlbedo(img) {
        const gl = this.gl;
        this.imageWidth = img.width;
        this.imageHeight = img.height;
        this.canvas.width = this.imageWidth;
        this.canvas.height = this.imageHeight;
        gl.viewport(0, 0, this.canvas.width, this.canvas.height);

        if (this.albedoTexture) gl.deleteTexture(this.albedoTexture);
        this.albedoTexture = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D, this.albedoTexture);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);

        this.preprocess(img);
        this.ready = true;
        this.render();
    }

    preprocess(img) {
        const gl = this.gl;
        const tempCanvas = document.createElement('canvas');
        tempCanvas.width = this.imageWidth;
        tempCanvas.height = this.imageHeight;
        const ctx = tempCanvas.getContext('2d');
        ctx.drawImage(img, 0, 0);
        const data = ctx.getImageData(0, 0, this.imageWidth, this.imageHeight);
        const pixels = data.data;
        const rows = []; // Store per-column results for second pass
        const colData = new Float32Array(this.imageWidth * 4);
        const globalCenter = this.imageHeight / 2;

        for (let x = 0; x < this.imageWidth; x++) {
            let first = -1;
            let last = -1;
            let count = 0;
            let sumY = 0;

            for (let y = 0; y < this.imageHeight; y++) {
                const alpha = pixels[(y * this.imageWidth + x) * 4 + 3];
                if (alpha > 5) {
                    if (first === -1) first = y;
                    last = y;
                    count++;
                    sumY += y;
                }
            }

            // Store raw for averaging pass
            rows.push({ top, height, count, sumY });
        }

        // --- Box-Filtered Strip Averaging ---
        const stripWidth = this.state.stripWidth || 1;
        for (let s = 0; s < this.imageWidth; s += stripWidth) {
            let avgTop = 0;
            let avgHeight = 0;
            let avgCount = 0;
            let avgSumY = 0;
            let validCount = 0;

            const end = Math.min(s + stripWidth, this.imageWidth);
            for (let x = s; x < end; x++) {
                if (rows[x].height > 0) {
                    avgTop += rows[x].top;
                    avgHeight += rows[x].height;
                    avgCount += rows[x].count;
                    avgSumY += rows[x].sumY;
                    validCount++;
                }
            }

            if (validCount > 0) {
                avgTop /= validCount;
                avgHeight /= validCount;
                for (let x = s; x < end; x++) {
                    rows[x].top = avgTop;
                    rows[x].height = avgHeight;
                    rows[x].count = avgCount / validCount;
                    rows[x].sumY = avgSumY / validCount;
                }
            }
        }

        // Second pass: Calculate mean height for Radial Deviation
        let sumHeight = 0;
        let validCount = 0;
        rows.forEach(r => {
            if (r.height > 0) {
                sumHeight += r.height;
                validCount++;
            }
        });
        const meanHeight = validCount > 0 ? sumHeight / validCount : 1;

        for (let x = 0; x < this.imageWidth; x++) {
            const r = rows[x];
            if (r.height > 0) {
                const normTop = r.top / this.imageHeight; // Normalized 0-1
                const normHeight = r.height / this.imageHeight;
                const avgY = r.sumY / r.count;
                const bias = (avgY - globalCenter) / this.imageHeight; // -0.5 to 0.5 range

                // Radial Deviation: How much this strip's height deviates from the average.
                // 1.0 = Average, >1.0 = Lump/Bulge, <1.0 = Crater/Dip.
                // Map to 0-1 range where 0.5 is neutral.
                const radialRatio = r.height / meanHeight;
                const encodedDeviation = Math.max(0, Math.min(1, (radialRatio - 1.0) * 1.0 + 0.5));

                colData[x * 4 + 0] = normTop;
                colData[x * 4 + 1] = normHeight;
                colData[x * 4 + 2] = bias + 0.5; // Offset to 0-1 for texture
                colData[x * 4 + 3] = encodedDeviation;
            } else {
                colData[x * 4 + 0] = 0;
                colData[x * 4 + 1] = 0;
                colData[x * 4 + 2] = 0.5;
                colData[x * 4 + 3] = 0.5; // Neutral deviation
            }
        }

        let globalMaxRadius = 0;
        for (let x = 0; x < this.imageWidth; x++) {
            const r = rows[x];
            if (r.height > 0) {
                const distTop = Math.abs(r.top - globalCenter);
                const distBot = Math.abs((r.top + r.height) - globalCenter);
                globalMaxRadius = Math.max(globalMaxRadius, distTop, distBot);
            }
        }
        this.globalMaxRadius = globalMaxRadius / this.imageHeight;

        if (this.dataTexture) gl.deleteTexture(this.dataTexture);
        this.dataTexture = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D, this.dataTexture);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, this.imageWidth, 1, 0, gl.RGBA, gl.FLOAT, colData);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);

        const ext = gl.getExtension('OES_texture_float');
        if (!ext) console.warn("Float textures not supported! Math might be crunchy.");
    }

    render() {
        if (!this.ready || !this.program) return;
        const gl = this.gl;

        gl.clearColor(0, 0, 0, 0);
        gl.clear(gl.COLOR_BUFFER_BIT);

        gl.useProgram(this.program);

        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, this.albedoTexture);
        gl.uniform1i(this.locs.albedo, 0);

        gl.activeTexture(gl.TEXTURE1);
        gl.bindTexture(gl.TEXTURE_2D, this.dataTexture);
        gl.uniform1i(this.locs.data, 1);

        gl.uniform1f(this.locs.angle, this.state.angle / 360);
        gl.uniform1f(this.locs.imgWidth, this.imageWidth);
        gl.uniform1f(this.locs.stripW, this.state.stripWidth);
        gl.uniform1f(this.locs.warp, this.state.warpFactor);
        gl.uniform1f(this.locs.mirror, this.state.mirrorShift * 0.5);
        gl.uniform1i(this.locs.debug, this.state.debug);
        gl.uniform1i(this.locs.showAxis, this.state.showAxis);
        gl.uniform1i(this.locs.useProfiles, this.state.useProfiles ? 1 : 0);
        gl.uniform1f(this.locs.globalMaxRadius, this.globalMaxRadius || 0.5);

        gl.enableVertexAttribArray(this.locs.pos);
        gl.bindBuffer(gl.ARRAY_BUFFER, this.buffers.quad);
        gl.vertexAttribPointer(this.locs.pos, 2, gl.FLOAT, false, 0, 0);

        gl.enableVertexAttribArray(this.locs.uv);
        gl.bindBuffer(gl.ARRAY_BUFFER, this.buffers.uv);
        gl.vertexAttribPointer(this.locs.uv, 2, gl.FLOAT, false, 0, 0);

        gl.enable(gl.BLEND);
        gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);

        gl.drawArrays(gl.TRIANGLES, 0, 6);
    }
}
