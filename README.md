It is a chase game or a running game made by the Monster(Abhishek Kumar), It is totally made do fun and on fictional bases . enjoy the game .

if any complain contact to developer through any mode.


https://campus-escape-gold.vercel.app/

you can also play at site.







# Campus Escape – The Shorts Run (Angular + Three.js)

Run out of the main gate in shorts while 70 guards shout "Why are you wearing shorts?!" and "Where is your ID?!".
Two modes: a 3D night run (default) and the original 2D map.

    npm install
    npm start        # http://localhost:4200
    npm run build    # production build in dist/

Controls
- 3D: WASD / arrows move (relative to the camera), Shift sprint, Q/E or mouse-drag turns the camera, Esc/P pause.
- Touch: left thumb moves, right thumb turns the camera, hold SPRINT.

Where to edit
- src/app/game3d/map3d.ts    – 3D layout in metres: buildings, roads, zones, guards per zone, pickups, gate
- src/app/game3d/sim3d.ts    – guard AI and tuning (TUNING at the top: speeds, vision, radio range)
- src/app/game3d/engine3d.ts – Three.js scene, textures, lighting, characters, camera
- src/app/game/              – 2D version + shared game state
- public/zones, public/zones3d – location photos (campus tour video and your night photos)

Open /?debug in the browser to expose window.__engine for testing.
