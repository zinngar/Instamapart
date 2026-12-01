# Instamapart

Turn any image into a [Litematica](https://www.curseforge.com/minecraft/mc-mods/litematica) schematic (`.litematic`). Build it flat on the ground as map art, stand it upright as a wall, or put it at any angle in 3D space, at whatever size you want.

**Live Demo:** [https://zinngar.github.io/Instamapart/](https://zinngar.github.io/Instamapart/)

**Hosted on GitHub:** [zinngar/Instamapart](https://github.com/zinngar/Instamapart)

## How to Use

1.  **Upload an Image.** You'll see a preview of the picture in blocks and a 3D preview you can drag to look around.
2.  **Pick a Size.** Use a map preset (1x1 to 4x4 maps) or type any width and height in blocks, up to 512. Leave "Keep image shape" checked to keep the image's proportions.
3.  **Pick Blocks.** Choose a block palette, or switch individual blocks on and off under "Choose which blocks to use". For windows, pick **Stained Glass** or **Stained Glass Panes**. Panes are thin, so they suit upright pictures, and their sides are joined up automatically in the schematic. Transparent pixels become air, which is handy for cut-out shapes.
4.  **Pick a Shape.**
    - **Flat**, **Curved: cylinder** (a tower, or a curved wall with "inside" on) or **Curved: sphere** (a ball, or a dome with "inside" on). "Wrap around" sets how much of the circle the picture covers, and 360° goes all the way round.
    - **Flag (wavy)** ripples the picture like cloth in the wind. Set how far it ripples and how many waves, and add a flag pole (oak fence by default, which you can swap like any block).
    - **Thickness** makes the picture a solid slab several blocks deep, good for cut-out signs and logos.
    - **Double-sided** shows the picture mirrored on the back layer, so it reads the right way round from both sides. It needs a thickness of 2 or more.
    - **Relief** pushes parts of the picture out towards you, like a carving: bright parts, dark parts, or a greyscale depth image you upload (white sticks out the most).
5.  **Pick an Angle.** Choose a preset (flat, upright facing any direction, ceiling) or set your own angle:
    - **Tilt back**: leans the top of the picture away from you. 90° is lying flat with the top pointing north.
    - **Turn**: rotates around the vertical axis, like Minecraft yaw (90° = facing west).
    - **Spin**: rotates the picture within its own plane.
    - **Fill gaps** makes angled pictures thicker so you can't see through them, at the cost of more blocks.
6.  **Swap Blocks (optional).** "Blocks in this schematic" lists every block used with how many you need. Swap any of them for another block, including one you type in yourself (the closest colours are suggested first), or choose "Don't use" to rematch those pixels to your other blocks.
7.  **Generate Litematic**, then download it. Put the file in `.minecraft/schematics` and load it with Litematica.

## Player Statues

Switch **Make** to **A player statue** to build a 3D statue of a Minecraft player instead of a picture.

- **Skin:** upload a skin PNG, or type a username and press **Load skin** (skins come from [mc-heads.net](https://mc-heads.net)). Slim (Alex-style) arms are detected automatically, and a plain mannequin shows until a skin is loaded.
- **Size:** 1 to 6 blocks per skin pixel (32 to 192 blocks tall). **Hollow inside** saves blocks on bigger statues.
- **Pose:** standing, walking, waving, sword raised, victory, aiming a bow, zombie arms, sitting or crossed swords, plus a head-turn slider.
- **Armour:** leather (any colour), chainmail, iron, gold, diamond, netherite or copper, with each piece switched on or off.
  - **Game textures:** press **Load the game's armour textures** and pick your Minecraft game file (on a Mac: `~/Library/Application Support/minecraft/versions/<version>/<version>.jar`; on Windows: `%appdata%\.minecraft\versions\<version>\<version>.jar`), or a resource pack .zip with your own armour textures. The armour is then laid out exactly as the game does it and each pixel is matched to a block. The file is read in your browser and never uploaded, and Instamapart doesn't include any of the game's textures itself.
  - **Solid blocks:** without the game's textures, metal armour is built from the real blocks (iron blocks, gold blocks, diamond blocks, netherite blocks, copper blocks) with a darker block for the trim, chainmail has see-through gaps, and leather is matched to your colour. Swap any of them in the materials list.
- **Cape:** a plain cape in any colour, or upload a cape image (the game's 64x32 cape layout).
- **Main hand and offhand:** each hand can hold a sword, axe, pickaxe, shovel, hoe (in wooden, stone, iron, golden, diamond or netherite), mace, bow, crossbow, trident or shield. Items are held the way the game holds them in third person (same position, angle and size); the item pictures are lookalikes drawn for Instamapart.
- Use **Turn** under Angle to choose which way the statue faces. The block palette, swaps and materials list work the same as for pictures.

The armour, weapon and shield looks are simple designs made for Instamapart, coloured by material.

## Gates With Guards

Switch **Make** to **A gate with guards** to build a wall with a gateway and two statue guards standing in front.

- **Wall:** width, height, thickness and block (stone bricks, cobblestone, deepslate bricks, blackstone bricks, bricks, sandstone, quartz or oak planks), with optional battlements along the top.
- **Opening:** width and height, with an arched or square top. Fill it with iron bars (a portcullis), oak fence or glass panes, or leave it open.
- **Picture:** tick "Put the uploaded picture on the wall" to cover the front of the wall with your picture, matched to your block palette.
- **Guards:** two guards (or none), using the Guards settings for skin, size, pose, armour and weapons. They can face out, away from the wall, or face each other across the gateway. The right-hand guard can be mirrored so the pair is symmetrical. With the **Crossed swords** pose, the guards' swords are aimed so the tips meet over the middle of the gateway.
- The gate faces south. Rotate it in Litematica when you place it.

## Running Locally

This application uses modern JavaScript modules (`type="module"`), which are blocked by browser security policies when you open the `index.html` file directly from your computer (i.e., using a `file:///...` path). To make it work, you need to serve the files from a simple local web server.

Here are a few easy ways to do this:

### Option 1: Using Python (Recommended if you have Python)

Most systems (macOS, Linux, and Windows with the Python installer) have Python. This is often the quickest method.

1.  Open a terminal (like Command Prompt, PowerShell, or Terminal) in the project folder.
2.  Try running one of the following commands. If one doesn't work, try the next one:

    ```bash
    # For Python 3 (most common)
    python3 -m http.server
    ```

    ```bash
    # For Windows, or if the above fails
    py -m http.server
    ```

    ```bash
    # For older systems with Python 2
    python -m SimpleHTTPServer
    ```
3.  Once the server is running, open your browser and go to `http://localhost:8000`.

### Option 2: Using Node.js / NPX (Recommended for developers)

If you have Node.js and npm installed, you can use the `serve` package without installing anything permanently.

1.  Open a terminal in the project folder.
2.  Run the following command:
    ```bash
    npx serve
    ```
3.  The command will output a local address (usually `http://localhost:3000`). Open that address in your browser.

### Option 3: Using a VS Code Extension (Easiest graphical option)

If you use Visual Studio Code as your editor, the **Live Server** extension is a great one-click solution.

1.  Install the [Live Server](https://marketplace.visualstudio.com/items?itemName=ritwickdey.LiveServer) extension from the VS Code Marketplace.
2.  Open the project folder in VS Code.
3.  Right-click the `index.html` file and select "Open with Live Server". A browser window will automatically open with the correct local server address.
