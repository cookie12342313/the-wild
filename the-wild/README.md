# THE WILD
Co-op cabin survival. 1-8 players, join by 4-letter room code, phones + PCs.

    npm install
    npm start        # http://localhost:3000

Friends on the same Wi-Fi: open http://YOUR-LAN-IP:3000. For the internet, deploy to Render/Railway/Fly (set PORT automatically; wss is handled).

Controls: WASD move, SPACE swing, E chop trees / repair barricades. Phones: joystick + buttons.

Where to add stuff: server.js -> CONFIG block (monsters MON, night EVENTS, cabin CB), tick() for game rules; public/index.html -> EV (event banners), draw() for visuals, fx() for particles.
