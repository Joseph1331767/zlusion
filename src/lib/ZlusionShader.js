/**
 * ZlusionShader.js
 * 
 * Provides the GLSL chunks required to implement Zlusion in any WebGL shader.
 */

export const ZlusionShader = {

    /**
     * Standard Uniforms definition.
     * Add `uniforms: ZlusionShader.uniforms` to your wrapper if using Three.js etc.
     */
    uniforms: {
        u_data: { value: null },      // The texture from Zlusion.analyze()
        u_angle: { value: 0.0 },      // 0.0 to 1.0 (or more)
        u_imageWidth: { value: 512 }, // Width of the source image
        u_stripWidth: { value: 1.0 }, // Width of a simulation strip
        u_warpCol: { value: 1.0 },    // Column stretch factor
        u_mirror: { value: 0.0 },     // Mirror oscillation
        u_loopMode: { value: 0 },     // 0=Loop, 1=PingPong, 2=Clamp
        u_slopeStrength: { value: 1.0 }, // Strength of profile derivatives
        u_useProfiles: { value: false }, // Toggle for dynamic profile distortion
    },

    /**
     * Vertex Shader Chunks
     * Just ensures we pass UVs correctly.
     */
    vertex: `
        varying vec2 v_zlusionUV;
        // Call this in main() to forward UVs, or just use your own v_texCoord
        void zlusion_setup(vec2 uv) {
            v_zlusionUV = uv;
        }
    `,

    /**
     * Fragment Shader Source
     * The heavy lifter.
     */
    fragment: `
        // --- ZLUSION CORE START ---
        uniform sampler2D u_data;
        uniform float u_angle;
        uniform float u_imageWidth;
        uniform float u_stripWidth;
        uniform float u_warpCol;
        uniform float u_mirror;
        uniform int u_loopMode; // 0=Loop, 1=PingPong, 2=Clamp
        uniform int u_blendMode; // 0=Step, 1=Linear, 2=Smoothstep
        uniform float u_slopeStrength; // Strength of silhouette-based derivatives
        uniform float u_axisOffset;    // Vertical offset for the rotation axis
        uniform float u_globalMaxRadius; // The maximum radius found in the asteroid
        uniform bool u_useProfiles;    // Toggle for dynamic profile distortion

        #ifndef PI
        #define PI 3.14159265
        #endif

        struct ZlusionResult {
            vec2 uv;       // The transformed UV to sample from your texture
            bool discardPixel; // True if outside the physical volume
            vec3 debugColor;   // For visualization
            bool isBackwards;  // True if in the return phase of PingPong
            vec2 geoAngles;    // x=theta (Vertical/Rolling), y=phi (Horizontal/Static)
        };

        // Helper: Apply the geometric curvature to a tangent-space normal
        // localNormal: The normal sampled from your normal map (range -1 to 1)
        // geoAngles: .x = Theta (X-axis rot), .y = Phi (Y-axis rot)
        vec3 zlusion_applyCurrentNormal(vec3 localNormal, vec2 geoAngles) {
            float theta = geoAngles.x;
            float phi = geoAngles.y;

            // 1. Apply Horizontal Curvature (Rotate around Y)
            // Positive Phi (Right side) should point Right (X+).
            // Normal (0,0,1) -> Rotate Y(phi) -> (sin(phi), 0, cos(phi))
            float cp = cos(phi);
            float sp = sin(phi);
            vec3 n_h = vec3(
                localNormal.x * cp + localNormal.z * sp,
                localNormal.y,
                -localNormal.x * sp + localNormal.z * cp
            );

            // 2. Apply Vertical/Rolling Curvature (Rotate around X)
            // Positive Theta (Bottom side in our V-down sys) -> Normal Down (Y-).
            // Normal (0,0,1) -> Rotate X(theta) -> (0, -sin(theta), cos(theta))?
            // Wait, previous logic: Theta=+90 (Bottom). Normal=(0,-1,0).
            // My previous code: y*c - z*s. 
            // If z=1, s=1. y' = -1. Correct.
            float ct = cos(theta);
            float st = sin(theta);
            
            return vec3(
                n_h.x,
                n_h.y * ct - n_h.z * st,
                n_h.y * st + n_h.z * ct
            );
        }

        // Helper to fetch data for a specific strip index
        vec4 getDataForStrip(float index, float numStrips) {
            float stripU = (index + 0.5) / numStrips;
            return texture2D(u_data, vec2(stripU, 0.5));
        }

        ZlusionResult zlusion_compute(vec2 inputUV) {
            ZlusionResult res;
            res.discardPixel = false;
            res.debugColor = vec3(0.0);

            float u = inputUV.x;
            float v = inputUV.y;

            // 1. Strip Calculation
            float numStrips = u_imageWidth / u_stripWidth;
            float rawIndex = u * numStrips;
            float indexFloor = floor(rawIndex);
            
            // 2. Fetch Data (Interpolated)
            vec4 data;
            
            if (u_blendMode == 0) {
                // STEP (Nearest)
                data = getDataForStrip(indexFloor, numStrips);
            } else {
                // Interpolation Logic
                // We want to interpolate between the current strip and the next based on position
                // However, "position" is relative to the center of the strip?
                // Let's say strip centers are at 0.5, 1.5, 2.5...
                // Ideally we interpolate from Center to Center.
                
                float centerPos = indexFloor + 0.5;
                float dist = rawIndex - centerPos; // -0.5 to 0.5
                
                float indexA = indexFloor;
                float indexB = indexFloor;
                float t = 0.0;
                
                if (dist > 0.0) {
                    indexB = indexFloor + 1.0;
                    t = dist; // 0 to 0.5
                } else {
                    indexB = indexFloor - 1.0;
                    t = -dist; // 0 to 0.5
                    // Wait, if we move left (-0.1), we want to interp towards index-1
                }
                
                // Re-think: simple linear interp between floor and ceil? 
                // rawIndex 5.0 -> Strip 5. rawIndex 5.9 -> Strip 5 (90%) Strip 6 (10%)?
                // No, standard bilinear is usually center-to-center.
                // Let's us simple rawIndex interpolation.
                // Center of Strip 5 is at 5.5. Center of Strip 6 is at 6.5.
                // Value 5.5 should range 1.0 Strip 5.
                // Value 6.0 should be 50% Strip 5, 50% Strip 6.
                
                float interpPos = rawIndex - 0.5;
                float iDown = floor(interpPos);
                float iUp = iDown + 1.0;
                float fraction = fract(interpPos);
                
                vec4 dataA = getDataForStrip(iDown, numStrips);
                vec4 dataB = getDataForStrip(iUp, numStrips);
                
                // Blend Function
                float blendT = fraction;
                if (u_blendMode == 2) {
                    // Smoothstep
                    blendT = fraction * fraction * (3.0 - 2.0 * fraction);
                }
                
                data = mix(dataA, dataB, blendT);
            }

            float rawTop = data.r;
            float height = data.g;
            // Convert Top-Down (Canvas) to Bottom-Up (GLSL)
            // Top=0.0 -> StartY = 1.0 - 0.0 - height
            float top = 1.0 - rawTop - height;
            float bias = (data.b - 0.5) * 2.0;
            float density = data.a;

            // Check if strip is empty
            if (height <= 0.001) {
                res.discardPixel = true;
                return res;
            }

            // 2b. Calculate Slopes (Silhouette Derivatives)
            // We need neighboring strip data to know the "shape" of the cylinder edge
            // Central Difference: (Next - Prev) / 2
            vec4 dataL = getDataForStrip(indexFloor - 1.0, numStrips);
            vec4 dataR = getDataForStrip(indexFloor + 1.0, numStrips);
            
            // Handle edges/empty neighbors by fallback to current
            if (dataL.g <= 0.001) dataL = data;
            if (dataR.g <= 0.001) dataR = data;

            float topL = dataL.r; float botL = topL + dataL.g;
            float topR = dataR.r; float botR = topR + dataR.g;
            float topC = top;     float botC = top + height;

            // dY / dX
            // dX in UV space is 1.0 / numStrips
            // But we can just treat dX as "1 unit strip" for relative slope strength?
            // To be physically correct, dX = 1.0 / numStrips.
            // But u_slopeStrength allows tuning anyway. 
            // Let's use raw difference.
            
            float dTop = (topR - topL) * 0.5;
            float dBot = (botR - botL) * 0.5;
            
            // Invert dTop because UV.y goes down? 
            // If right neighbor is Lower (higher Y), the slope is "Down".
            // Visually "Down" means normal should point... Down?
            // Actually, if edge goes down, the surface is seemingly "tilting" towards positive Y.
            // So +dY means +NormalY. This seems correct.

            // Interpolate slope for current V
            // We use the UNWARPED v relative to the strip top/bottom?
            // "v" is the input UV.y. The strip spans [top, top+height].
            // Normalize v to 0..1 within the strip.
            float stripV = (v - top) / height; 
            
            // Mix slopes
            float currentSlope = mix(dTop, dBot, stripV);
            
            // Scale by Strength (and arbitrary factor to make it visible)
            // Since dY is in UV space (0-1), and strips are narrow, the real geometric slope is steep.
            // We likely need to boost this or account for aspect ratio. 
            // Let's just use the strength mult.
            currentSlope *= u_slopeStrength * 10.0; // *10 arbitrary boost for visibility

            // 3. Mirror / Wobble Calculation
            // Oscillate the center vertically based on angle + mirror factor
            // We multiply freq by 2PI * 2 (4PI) so one full rotation syncs up
            float localCenter = top + height * 0.5;
            float axisY = 0.5 + u_axisOffset;
            float distFromAxis = localCenter - axisY;
            float wobble = distFromAxis * cos(u_angle * 4.0 * PI * u_mirror);
            float shiftedCenter = axisY + wobble;

            float currentTop = shiftedCenter - height * 0.5;
            float currentBottom = shiftedCenter + height * 0.5;

            // 4. Bounds Check
            if (v < currentTop || v > currentBottom) {
                res.discardPixel = true;
                return res;
            }

            // 5. Spherical Mapping
            // Map V to spherical curve (-1 to 1)
            float distTop = abs(currentTop - 0.5);
            float distBot = abs(currentBottom - 0.5);
            float maxRadius = max(distTop, distBot);
            
            // --- STABLE GEOMETRY DISTORTION ---
            float radialNormalTilt = 0.0;
            float flowDistortion = 0.0;

            if (u_useProfiles) {
                // 1. Get Deviation for this strip (current longitude)
                // encodedDeviation 0.5 = 1.0x radius, 1.0 = 1.5x, 0.0 = 0.5x
                float dev = (data.a - 0.5) * 1.0 + 1.0;
                
                // 2. Weight by longitudinal profile (cos(theta))
                // We use an approx theta based on the silhouette radius
                float y_approx = (v - 0.5) / maxRadius;
                float theta_approx = asin(clamp(y_approx, -0.999, 0.999));
                float vWeight = abs(cos(theta_approx)); 

                // 3. Normal Refinement (Latitude Slope)
                vec4 dataL_dev = getDataForStrip(indexFloor - 1.0, numStrips);
                vec4 dataR_dev = getDataForStrip(indexFloor + 1.0, numStrips);
                if (dataL_dev.g <= 0.001) dataL_dev = data;
                if (dataR_dev.g <= 0.001) dataR_dev = data;

                float devL = (dataL_dev.a - 0.5) * 1.0 + 1.0;
                float devR = (dataR_dev.a - 0.5) * 1.0 + 1.0;
                
                // Radius slope along the equator
                float dRadius = (devR - devL) * 0.5;
                radialNormalTilt = atan(dRadius * vWeight * u_slopeStrength * 5.0);

                // 4. Internal Flow Distortion
                // We "hallucinate" surface expansion by slowing down the flow over humps (dev > 1.0)
                // and speeding it up through dips (dev < 1.0).
                // This gives the visual of a 3D hump without the pole streaks.
                flowDistortion = (1.0 - dev) * 0.3 * vWeight;
            }

            // --- LOCAL-CENTER MAPPING ---
            // Map relative to the strip's internal center (shiftedCenter).
            // This ensures every strip is perfectly symmetric relative to its horizon,
            // eliminating velocity jumps and racing edges.
            float localRadius = height * 0.5;
            if (localRadius < 0.001) { res.discardPixel = true; return res; }

            // Scale v to -1..1 range relative to the local center
            float y_local = (v - shiftedCenter) / localRadius;
            float theta = asin(clamp(y_local, -0.9999, 0.9999));

            // Apply internal flow distortion (adding the "lumpy" texture shift)
            theta += flowDistortion;
            
            // Horizontal Curvature (Static Sphere approximation) + Silhouette Derivative
            // Map U (0..1) to (-1..1) for horizontal sphere
            float x_spherical = (u - 0.5) * 2.0;
            x_spherical = clamp(x_spherical, -0.99, 0.99);
            float phiBase = asin(x_spherical);
            
            // Add derivative angles
            float phiDelta = atan(currentSlope);
            
            float phi = phiBase + phiDelta + radialNormalTilt;

            res.geoAngles = vec2(theta, phi);
            
            // 6. Apply Rotation
            float finalTheta = theta + (u_angle * 2.0 * PI);

            // 7. Loop Logic
            float normalizedTheta = (finalTheta / PI) + 0.5;
            float sampledV = 0.0;
            res.isBackwards = false;

            if (u_loopMode == 0) {
                // LOOP (Sawtooth)
                sampledV = fract(normalizedTheta);
            } else if (u_loopMode == 1) {
                // PING PONG (Triangle Wave)
                float cycle = fract(normalizedTheta * 0.5);
                sampledV = 1.0 - abs(cycle * 2.0 - 1.0);
                
                // If cycle is > 0.5, we are in the 1->0 return phase (Backwards)
                if (cycle > 0.5) res.isBackwards = true;
            } else {
                // CLAMP
                sampledV = clamp(normalizedTheta, 0.0, 1.0);
            }

            // 8. Final UV
            res.uv = vec2(u, top + sampledV * height);
            
            return res;
        }
        // --- ZLUSION CORE END ---
    `
}
