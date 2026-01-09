
import { AsteroidRenderer } from './AsteroidRenderer.js';

document.addEventListener('DOMContentLoaded', async () => {
    const canvas = document.getElementById('canvas');
    const renderer = new AsteroidRenderer(canvas);
    await renderer.init();

    // --- State Management ---
    const localState = {
        animSpeed: 0,
        animationLoop: null
    };

    // --- UI Handlers ---
    const angleSlider = document.getElementById('angle');
    angleSlider.oninput = (e) => {
        const val = parseFloat(e.target.value);
        document.getElementById('angleVal').textContent = Math.floor(val) + '°';
        renderer.setParams({ angle: val });
    };

    document.getElementById('animSpeed').oninput = (e) => {
        localState.animSpeed = parseFloat(e.target.value);
        document.getElementById('speedVal').textContent = localState.animSpeed.toFixed(1);
    };

    document.getElementById('stripDensity').oninput = (e) => {
        const val = parseInt(e.target.value);
        document.getElementById('stripDensityVal').textContent = val + ' px';
        renderer.setParams({ stripWidth: val });
    };

    document.getElementById('warpFactor').oninput = (e) => {
        const val = parseFloat(e.target.value) / 100;
        document.getElementById('warpVal').textContent = val.toFixed(2);
        renderer.setParams({ warpFactor: val });
    };

    document.getElementById('mirrorShift').oninput = (e) => {
        const val = parseFloat(e.target.value) / 100;
        document.getElementById('mirrorVal').textContent = val.toFixed(2);
        renderer.setParams({ mirrorShift: val });
    };

    document.getElementById('albedoFile').onchange = (e) => {
        const file = e.target.files[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = (ev) => {
            const img = new Image();
            img.onload = () => renderer.loadAlbedo(img);
            img.src = ev.target.result;
        };
        reader.readAsDataURL(file);
    };

    window.toggleDebug = () => {
        renderer.state.debug = !renderer.state.debug;
        renderer.render();
    };

    window.toggleAxis = () => {
        renderer.state.showAxis = !renderer.state.showAxis;
        renderer.render();
    };

    window.toggleProfile = () => {
        renderer.state.useProfiles = !renderer.state.useProfiles;
        renderer.render();
    };

    window.resetParams = () => {
        localState.animSpeed = 0;
        renderer.setParams({
            angle: 0,
            warpFactor: 1.0,
            mirrorShift: 1.0,
            stripWidth: 1,
            useProfiles: false
        });

        // Reset UI elements
        angleSlider.value = 0;
        document.getElementById('animSpeed').value = 0;
        document.getElementById('stripDensity').value = 1;
        document.getElementById('warpFactor').value = 100;
        document.getElementById('mirrorShift').value = 100;

        document.getElementById('angleVal').textContent = '0°';
        document.getElementById('speedVal').textContent = '0.0';
        document.getElementById('stripDensityVal').textContent = '1 px';
        document.getElementById('warpVal').textContent = '1.00';
        document.getElementById('mirrorVal').textContent = '1.00';
    };

    window.generateSampleAsteroid = () => {
        const size = 512;
        const c = document.createElement('canvas');
        c.width = size; c.height = size;
        const ctx = c.getContext('2d');

        ctx.fillStyle = '#00000000'; ctx.clearRect(0, 0, size, size);

        ctx.beginPath();
        ctx.fillStyle = '#887c6f';
        ctx.arc(200, 300, 80, 0, Math.PI * 2);
        ctx.arc(320, 200, 50, 0, Math.PI * 2);
        ctx.rect(200, 210, 120, 60);
        ctx.fill();

        for (let i = 0; i < 3000; i++) {
            ctx.fillStyle = Math.random() > 0.5 ? '#645b53' : '#a0958a';
            if (Math.random() > 0.9) ctx.fillStyle = '#4a0000'; // iron deposit
            ctx.globalCompositeOperation = 'source-atop';
            ctx.fillRect(Math.random() * size, Math.random() * size, 3, 3);
        }

        const img = new Image();
        img.onload = () => renderer.loadAlbedo(img);
        img.src = c.toDataURL();
    };

    // --- Animation Loop ---
    function animate() {
        if (localState.animSpeed > 0) {
            let newAngle = (renderer.state.angle + localState.animSpeed * 0.1) % 360;
            renderer.setParams({ angle: newAngle });

            // Update slider UI
            angleSlider.value = newAngle;
            document.getElementById('angleVal').textContent = Math.floor(newAngle) + '°';
        } else {
            // even if paused, we might want to re-render if dragged? 
            // setParams calls render, so we are good.
        }
        requestAnimationFrame(animate);
    }

    animate();
    window.generateSampleAsteroid();
});
