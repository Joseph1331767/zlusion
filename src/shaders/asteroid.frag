precision highp float;
varying vec2 v_texCoord;

uniform sampler2D u_albedo;
uniform sampler2D u_data; // Precomputed column data: R=top, G=height, B=bias, A=speed
uniform float u_angle;    // 0 to 1
uniform float u_imgWidth; // Total Image width in px
uniform float u_stripW;   // Width of a single strip in px
uniform float u_warp;     // Circular stretch factor
uniform float u_mirror;   // Mirror shift amount
uniform bool u_debug;
uniform bool u_showAxis;
uniform bool u_useProfiles;

#define PI 3.14159265

void main() {
    float u = v_texCoord.x;
    float v = v_texCoord.y;
    
    // --- STRIP QUANTIZATION ---
    // Calculate the UV coordinate of the start of the current strip
    float numStrips = u_imgWidth / u_stripW;
    float stripIndex = floor(u * numStrips);
    float stripU = (stripIndex + 0.5) / numStrips;
    
    // Sample column data using the quantized strip center
    vec4 data = texture2D(u_data, vec2(stripU, 0.5));
    float top = data.r;
    float height = data.g;
    float bias = (data.b - 0.5) * 2.0; // Normalized -1 to 1 relative to axis
    float speedMult = data.a;

    if (height <= 0.01) { discard; }

    // 1. ASYMMETRY MIRRORING
    // We oscillate the strip's center position around the global axis (0.5)
    // We double the frequency (4.0 * PI) because the user perceives one full texture loop 
    // as 360 degrees. We need the physical mass to return to start (2PI cycle) 
    // exactly when the visual texture loops (angle 0->1).
    
    float localCenter = top + height * 0.5;
    float distFromAxis = localCenter - 0.5;
    float shiftedCenter = 0.5 + distFromAxis * cos(u_angle * 4.0 * PI * u_mirror);
    
    // Effective boundaries after shift
    float currentTop = shiftedCenter - height * 0.5;
    float currentBottom = shiftedCenter + height * 0.5;

    // Axis Line Visualization
    // The logical axis is the screen center 0.5
    if (u_showAxis) {
            if (abs(v - 0.5) < 0.002) {
                gl_FragColor = vec4(1.0, 0.0, 0.4, 1.0); // Hot pink axis
                return;
            }
    }

    if (v < currentTop || v > currentBottom) { discard; }

    // 2. MAPPING & WARPING
    // Map the current pixel position to local 0.0-1.0 space within the strip
    float localV = (v - currentTop) / height;
    
    // 3. ROTATION & SAMPLING
    // THEORETICAL SPHERE MAPPING
    // To avoid "pole stretching", we define a virtual sphere for this strip
    // whose radius reaches exactly the furthest opaque pixel.
    
    float distTop = abs(currentTop - 0.5);
    float distBot = abs(currentBottom - 0.5);
    float maxRadius = max(distTop, distBot);
    
    if (maxRadius < 0.001) { discard; }

    // --- STABLE GEOMETRY DISTORTION ---
    float flowDistortion = 0.0;
    if (u_useProfiles) {
        // De-normalize deviation: 0.5=1.0x, 1.0=1.5x, 0.0=0.5x
        float dev = (data.a - 0.5) * 1.0 + 1.0;
        
        // Weight by longitudinal profile (cos(theta))
        float y_approx = (v - 0.5) / maxRadius;
        float theta_approx = asin(clamp(y_approx, -0.99, 0.99));
        float vWeight = abs(cos(theta_approx));
        
        // Internal Flow Distortion: Halucinate surface expansion/compression
        flowDistortion = (1.0 - dev) * 0.3 * vWeight;
    }

    // --- STABLE PROJECTION ---
    float y_spherical = (v - 0.5) / maxRadius;
    y_spherical = clamp(y_spherical, -0.99, 0.99);
    
    // --- LOCAL-CENTER MAPPING ---
    // Map relative to the strip's animated center (shiftedCenter)
    float localRadius = height * 0.5;
    if (localRadius < 0.001) { discard; }

    float y_local = (v - shiftedCenter) / localRadius;
    float theta = asin(clamp(y_local, -0.99, 0.99));

    // Apply internal flow distortion
    theta += flowDistortion;
    
    // 2. Add Rotation
    float finalTheta = theta + (u_angle * 2.0 * PI);
    
    // 3. Linear Angle Mapping (Cylindrical)
    // Instead of sin() which stops at the poles, we maps angle directly to UV.
    // This creates a constant flow speed around the form.
    
    // Normalize angle to Texture Space:
    // theta is -PI/2 .. PI/2.
    // We map 180 degrees (PI) to exactly 1 full texture height.
    float normalizedTheta = (finalTheta / PI) + 0.5;
    
    // Wrap texture continuously (Sawtooth / Conveyor Belt)
    // This ensures that as a pixel leaves the top, it immediately reappears at the bottom
    float sampledV = fract(normalizedTheta);
    
    // 4. Map back to Texture Coordinates
    // No "finalV" scaling needed because we mapped directly to UV 0..1
    // We just use sampledV directly relative to the strip top/height.
    vec2 sampleCoord = vec2(u, top + sampledV * height);
    vec4 color = texture2D(u_albedo, sampleCoord);

    // Grid overlay
    if (u_debug) {
        bool xGrid = fract(u * numStrips) < 0.1;
        if (xGrid) { color.rgb += 0.2; }
        
        // Show top/bottom bounds of strip in green
        if (abs(v - currentTop) < 0.005 || abs(v - currentBottom) < 0.005) {
            color = vec4(0.0, 1.0, 0.0, 1.0);
        }
    }

    gl_FragColor = color;
}
