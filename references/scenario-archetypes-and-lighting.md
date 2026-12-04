# Scenario Archetypes, Tone & Physical Lighting Playbook

## Table of Contents

1. [Stage 1 Creative Direction & Multi-Act Brief Template](#1-stage-1-creative-direction--multi-act-brief-template)
2. [Six Physical Lighting Regimes](#2-six-physical-lighting-regimes)
3. [Eight Cross-Genre Scenario Archetypes](#3-eight-cross-genre-scenario-archetypes)
4. [Human-Presence Staging Without Uncanny Mannequins](#4-human-presence-staging-without-uncanny-mannequins)
5. [Spatial Composition & Multi-Act Pacing Rules](#5-spatial-composition--multi-act-pacing-rules)

---

## 1. Stage 1 Creative Direction & Multi-Act Brief Template

Never jump straight into writing Three.js geometry. A scene without an upfront tone, lighting hierarchy, spatial reveal, and sound arc collapses into a random collection of props floating in uniform fog. Author this 1-page brief before writing any world code:

```markdown
## Creative Brief: <Scenario Title>
- **Tone & Emotional Arc:** <e.g., claustrophobic industrial tension -> quiet awe at open horizon>
- **Visual & Film Lineage:** <e.g., anamorphic 35mm wet night documentary, or crisp 50mm sunlit Swiss horology macro>
- **Tone Mapping & Exposure:** <AgXToneMapping (organic highlight roll-off, neon/fire saturation control) or ACESFilmicToneMapping (punchy theatrical contrast); initial exposure>
- **Multi-Act Spatial Progression (e.g., 20s master):**
  - Act 1 (0.0s–6.5s): <Tight framing / establishing motif / foreground hero anchor>
  - Act 2 (6.5s–13.5s): <Mid-corridor / mechanical climax / density peak / primary physical FX>
  - Act 3 (13.5s–20.0s): <Spatial release / horizon reveal / reflective basin / optical breath>
- **Lighting Hierarchy (Kelvin + Ratios):**
  - Key: <primary directional or practical light, Kelvin, shadow caster>
  - Fill / Bounce: <hemisphere, sky dome, or practical bounce; never flat grey ambient>
  - Rim / Practicals: <edge-separating backlights, emissive signage, sparks, caustics>
- **Color Script:** <Dominant shadow hue, midtone material anchor, restrained accent hue (<15% frame area)>
- **Human-Presence Staging:** <First-person POV camera biomechanics / distant suited silhouettes / lived-in props; zero close-up procedural organic faces or hands>
- **Sound Plan:** <Musical mode + 3-act chord progression + instrumentation, OR explicit diegetic-only physical Foley>
- **Offline Reference Folder (`refs/`):** <List of target photographs, architectural/mechanical diagrams, and material notes stored in `refs/`>
```

---

## 2. Six Physical Lighting Regimes

Every lighting setup obeys inverse-square falloff (`decay = 2`), real color temperature ratios, and non-zero shadow depth. Never illuminate an entire scene with a bright flat `AmbientLight`.

| Regime | Key Source & Kelvin | Fill / Sky Strategy | Shadow & Contrast Profile | Atmosphere & Tone Mapper |
|---|---|---|---|---|
| **Harsh Midday Daylight** | High directional sun (`5600K`, `55°–72°` elevation, `intensity 3.2–4.5`, crisp PCF shadow map) | Rayleigh blue sky dome (`fog: false`) + warm ground bounce hemisphere (`0x7aa7d9` / `0x6b5a47`, `0.55`) | Deep crisp cast shadows (`4:1–6:1` key-to-fill), strong GTAO crevice grounding | Subtle horizon aerial perspective (`FogExp2` matched to Rayleigh horizon); `AgXToneMapping` |
| **Golden Hour / Low Sun** | Grazing directional sun (`3000K–3600K`, `6°–14°` elevation, warm amber `0xffb46e`, long raking shadows) | Deep indigo zenith opposing peach/gold Mie horizon glow; cool shadow fill (`0x3c527a`) | Long dramatic shadows, strong specular grazing sheen on rough ground and foliage | Mie forward-scattering haze + optional `GodraysNode` shafts; `AgXToneMapping` |
| **Overcast / Foggy Twilight** | Soft high-angle diffused sun (`6500K–7200K`, low intensity `1.1–1.5`, wide soft shadow frustum) | Bright cool-grey overcast dome (`0x9aa8b8`) + damp dark ground bounce (`0x283038`) | Low-contrast diffused modeling; GTAO crevice darkness carries almost all depth separation | Layered ground mist + exponential fog matching overcast horizon; `AgXToneMapping` |
| **Neon / Urban Night** | No flat sun; dark twilight/moon directional rim (`8500K`, `0.25–0.45`) + motivated practical lights (streetlamps `4800K`, shop interiors `3400K`, neon signage) | Deep blue-hour sky zenith (`0x0c1b33`, `fog: false`) + planar `reflector()` wet-ground bounce | High-contrast pools of light separated by rich dark wet crevices (never crushed `#000` everywhere) | Volumetric lamp cones (`LAYER.NO_REFLECT`), luminance-capped bloom + 2px anamorphic streaks; `ACESFilmicToneMapping` or `AgXToneMapping` |
| **Firelight / Forge / Volcanic** | Flickering Planckian blackbody point lights (`1600K–2800K`, multi-frequency Perlin/noise intensity + micro-position jitter) | Cool ambient counter-fill (`0x18253a`, `0.2`) so shadow planes stay readable and cinematic | Strong warm-vs-cool complementary contrast, bright incandescent sparks (`HDR > 4.0`) | Curl-noise rising smoke illuminated from below + red-channel halation; `AgXToneMapping` (prevents ACES yellow clipping on fire cores) |
| **Bioluminescent / Deep Sea** | Zero sun; localized cyan/emerald/violet emissive organic emitters (`HDR 2.5–6.0`) + subtle top-down pelagic depth attenuation | Beer-Lambert depth absorption (`exp(-depth * vec3(0.42, 0.14, 0.06))`) turning distance deep Prussian teal | Dramatic spotlight pools emerging from turbid abyssal volume | Marine snow GPU particles + volumetric scattering cones + dual-wave caustics in shallow zones; `AgXToneMapping` |

### Key Lighting Discipline

- **Practical lights must have physical fixtures.** Every point light or spotlight needs a visible bulb, lantern housing, neon tube, welding arc, molten crack, or bioluminescent organ at its origin with matching emissive luminance.
- **Keep shadow frustums tight around the active camera path.** A `2048x2048` shadow map stretched across `400m` yields jagged stair-step texels; fit directional shadow bounds to `±25m–±45m` around the camera corridor (or follow the camera snapped to texel increments to prevent shadow swimming).
- **Never fog out the sky dome.** Always set `fog: false` on sky domes and distant celestial layers so scene `FogExp2` or TSL depth fog does not turn twilight or sunlit skies into a black wall.

---

## 3. Eight Cross-Genre Scenario Archetypes

Use these concrete engineering blueprints to prevent genre reskinning. Every archetype specifies its structural geometry, hero focal craft, physical motion, lighting, and acoustic direction.

### 3.1 Urban Night & Rain-Slicked Street / Alley
- **Spatial Grammar:** Tight vertical canyon (`6m–9m` width, 3–6 story facades with recessed storefronts, shutters, projecting AC cages, overhead catenary cables) breaking into an open plaza, canal, or sky reveal in Act 3.
- **Hero Foreground Craft:** Multi-part leaking pipes with bolted flanges and parabolic 3D water arcs + ballistic droplets; cluttered shop interiors (countertops, dishes, broken stools, sparking machinery); cracked asphalt with Worley crack masks feeding puddle roughness (`0.04` mirror puddles vs `0.84` damp tarmac); 3D facade mullions, cornices, weathered graffiti decals, and grid-snapped flickering upper windows.
- **Physical FX:** Planar `reflector()` road puddles and sealed retaining-wall basins (`LAYER.NO_REFLECT` isolation), splash ripple rings, ballistic sparks bouncing off counters, rising vent steam, and wind-curled tumbling paper debris.
- **Lighting & Sound:** Blue-hour zenith + warm practical interiors + cool streetlamps + magenta/cyan signage accents; biomechanical wet footsteps phase-locked to chest-mounted bodycam gait, steam hiss, electrical snaps, and distant urban hum.

### 3.2 Architectural Interior (Workshop, Library, Cathedral, Lab)
- **Spatial Grammar:** Real structural load paths — load-bearing columns, timber or steel trusses, window reveals with real wall thickness (`0.3m–0.6m`), floorboard or tile grout seams, baseboards, crown molding, and ceiling fixtures.
- **Hero Foreground Craft:** Dense storytelling surfaces — e.g., an alpine watchmaker's bench with brass gear trains, tweezers, magnifier loupe, recessed glass trays, wood grain with tool gouges, and leather mat wear; or a brutalist research lab with bolted stainless manifolds, glass flasks (`viewportSharedTexture` refraction), and status scopes.
- **Physical FX:** Volumetric dust motes drifting through angled window sunbeams (`GodraysNode` or soft depth-faded shafts), swinging pendulum or rotating escapement gears, rising tea/coffee steam, subtle cloth curtain draft sway.
- **Lighting & Sound:** Strong window directional key creating crisp bounce pockets + `GTAONode`/`SSGINode` color bleed across interior walls + warm desk-lamp practicals; room-impulse convolution reverb (`ConvolverNode` synthetic IR matched to room volume and surface hardness) + crisp diegetic mechanical Foley (ticks, creaks, glass resonance).

### 3.3 Natural Landscape (Alpine Valley, Canyon, Forest, Volcanic Ridge)
- **Spatial Grammar:** Multi-scale terrain heightfield combining domain-warped ridged multifractal peaks, hydraulic erosion gullies, stratified cliff terraces, talus boulder aprons at cliff bases, and winding riverbed cuts.
- **Hero Foreground Craft:** Space-colonization or recursive L-system trunks with flared root buttresses, rough bark normal maps, multi-level branching boughs, and alpha-tested or curved-blade foliage clusters; lichen-crusted rocks with stratified bedding planes; wildflower/fern/grass instanced blades with ground-contact AO darkening.
- **Physical FX:** Multi-frequency wind gust field traveling as a world-space wave across grass and tree crowns (bending trunks slowly, twigs rapidly with phase lag), drifting pollen/ash/snow particles via GPU compute, cascading stream rapids with aerated whitewater foam.
- **Lighting & Sound:** Golden hour or crisp daylight Rayleigh + Mie sky dome, cloud shadow projection scrolling slowly across terrain, aerial perspective shifting distant ridges toward sky horizon; wind rushing through needles/grass, stream babble, and optional acoustic modal strings.

### 3.4 Oceans, Rivers & Flooded Basins
- **Spatial Grammar:** Open horizon or rocky headland / harbor seawall framing layered water depth from shallow translucent shore (`< 1.5m`) to deep pelagic drop-off.
- **Hero Foreground Craft:** Barnacle-encrusted pilings or basalt breakwaters with dark wet-porosity waterline bands (`roughness 0.12`, albedo darkened `0.45x` within wave-splash height), weathered dock planks, mooring cleats, coiled rope sweeps.
- **Physical FX:** Sum-of-Gerstner / Phillips spectral wave displacement (vertex + fragment high-frequency ripples), LEAN/Toksvig roughness preservation at grazing horizon angles (eliminating distant water aliasing), Beer-Lambert depth absorption + refracted seabed via `viewportSharedTexture()`, dual-wave animated seabed caustics, and foam masks driven by wave-crest Jacobian folding and shoreline depth.
- **Lighting & Sound:** Low raking sun or storm-break shafts producing shimmering Fresnel glints across wave facets (`F0 = 0.02`); rhythmic surf surge, hull/dock creak, wind spray hiss, and low harmonic swell.

### 3.5 Subterranean Caves, Tunnels & Mines
- **Spatial Grammar:** Enclosed irregular rock cavern carved by 3D SDF / Marching Cubes or displaced radial tunnel splines with stalactites, stalagmites, ribbed concrete or timber mine bracing, and subterranean water channels.
- **Hero Foreground Craft:** Wet mineral striations (calcite, wet basalt, oxidized iron seepage), dripping stalactite tips with periodic falling water drops, riveted steel rail tracks or bolted utility conduits, glowing crystal veins or hanging caged work-lamps.
- **Physical FX:** Periodic gravity-accelerated water drops detaching from stalactites and spawning expanding concentric ripples in subterranean pools, drifting cold vapor, subtle flickering lantern sway on a damped pendulum.
- **Lighting & Sound:** Total darkness outside motivated sources — handheld/mounted headlamp beam or warm caged bulbs (`2700K`) + glowing mineral accents; long cavernous FDN/synthetic-IR reverb (`3.5s–6.0s` RT60), pitched water-drop plinks (resonant bandpass sine chirps), and deep sub-bass cavern air resonance.

### 3.6 Mechanical, Industrial & Cybernetic Facilities
- **Spatial Grammar:** Heavy modular bays — I-beam gantries, diamond-plate catwalks with safety handrails and toe-boards, overhead crane tracks, bundled hydraulic hoses (`CatmullRomCurve3` Frenet tubes), turbine housings, and recessed control alcoves.
- **Hero Foreground Craft:** Chamfered housings with hex bolt rings, pressure gauges with glass covers and animated needles, heat-blued exhaust manifolds, grease stains below bearings, hazard striping worn along high-traffic edges, and active plasma/welding or coolant-leak fixtures.
- **Physical FX:** Rotating flywheels/pistons driven by exact kinematic crank-slider equations, pressurized steam relief bursts, ballistic welding sparks with floor bounce and Planckian cooling (`6000K` white-blue -> `1400K` ember red), shimmering heat distortion above exhaust vents.
- **Lighting & Sound:** Cool overhead sodium/metal-halide high-bay pools (`4200K`) cut by intense warm hazard beacons and welding arcs; rhythmic heavy machinery pistons, turbine whine, pneumatic hiss, and industrial metallic room reflections.

### 3.7 Aerial Atmospheres, Clouds & High-Altitude Flight
- **Spatial Grammar:** Expansive cloud decks, mountain ridges piercing inversion layers, floating architectural or aerospace structures, and true curved-horizon Rayleigh/Mie atmospheric scattering.
- **Hero Foreground Craft:** If viewed from a wing/cockpit/drone frame: riveted airfoil panels, navigation strobes, weathered pitot/sensor mounts, or crisp foreground cloud wisps rushing past the lens to sell high velocity.
- **Physical FX:** Volumetric raymarched cumulus/stratus cloud layers (Worley-Perlin 3D density, Beer-powder silver lining `1 - exp(-2*d)`, Henyey-Greenstein dual-lobe Mie forward scatter `g1 = 0.72, g2 = -0.25`), trailing wingtip condensation vortices, and banked aerodynamic camera splines with realistic roll-into-turn lag and mild turbulence buffet.
- **Lighting & Sound:** High-altitude crisp solar illumination with strong zenith-to-horizon Rayleigh gradient and silver-lined cloud edges; stereo wind-rush filtered noise modulated by bank angle/airspeed + expansive Lydian pad harmonies.

### 3.8 Cosmic, Orbital & Astrophysical Phenomena
- **Spatial Grammar:** Immense scale contrast — crisp sunlit foreground spacecraft truss, asteroid ridge, or planetary ring boulder anchored against massive curved planetary limb, accretion disk, or volumetric nebula.
- **Hero Foreground Craft:** Multi-layer thermal MLI gold foil (crinkled procedural normal map, high metalness `0.92`, varied roughness `0.22–0.48`), machined docking collars, solar-array cell grids with specular blue-violet silicon sheen, or cratered regolith with sharp micro-relief.
- **Physical FX:** Relativistic gravitational lensing / bent accretion disk shader or volumetric raymarched emission/absorption nebula (`Planckian` temperature gradients), rotating ring-ice instanced boulders catching grazing solar keylight, thruster RCS cold-gas plume bursts.
- **Lighting & Sound:** Unscattered razor-sharp solar directional key (`5800K`, pitch-black shadows) balanced by huge soft planetary albedo bounce (`earthshine` cyan-blue fill from below) and thin Rayleigh atmospheric limb halo; sparse ambient harmonic drones, low sub-bass structure vibration, and crystal-clear synthetic space telemetry (respecting vacuum acoustics — internal hull vibrations rather than air whooshes).

---

## 4. Human-Presence Staging Without Uncanny Mannequins

Pure HTML/JS procedural modeling excels at architecture, machinery, fluids, terrain, foliage, weather, and optics — and fails hard at close-up organic human faces, bare hands, hair strands, or anatomical muscles. Attempting to sculpt a photorealistic face out of spheres and capsules guarantees failure during macro close-up review.

Stage human presence authentically using four cinema-proven techniques:
1. **First-Person POV Camera Biomechanics:** Put the viewer inside the human body — chest-mounted bodycam or eye-level handheld rig with asymmetric heel-strike cadence, horizontal sway, shoulder roll, subtle breathing, and phase-locked footsteps.
2. **Environmental Storytelling & Warm-Trace Props:** Half-eaten ramen bowls with rising steam, an overturned stool, a ticking watch left beside magnifier tweezers, wet footprints, a freshly dropped wrench, or a flickering terminal cursor communicate human life more convincingly than a mannequin.
3. **Silhouettes & Backlit Distant Figures:** Beyond `15m–25m`, strongly backlit fog silhouettes or dark raincoated/armored figures in motion read as believable human scale anchors without exposing facial geometry.
4. **Suited / Visored / Cybernetic Figures (Mid-Range Only):** When a prompt explicitly calls for a visible figure at mid-range (`6m–15m`), stage hard-surface articulated armor, reflective visor helmets, or robotic chassis where procedural mechanical bevels and PBR reflections look genuinely photorealistic.

---

## 5. Spatial Composition & Multi-Act Pacing Rules

- **Foreground / Midground / Background Layering:** Every hero beat frame must place a dark or textured framing element in the near foreground (`0.8m–3.5m` from lens) to create parallax and depth compression against the midground subject and distant horizon.
- **Leading Lines & Visual Anchors:** Use curb edges, pipes, cables, timber beams, water reflections, or light shafts to pull the viewer's eye toward the Act 3 destination from frame 1.
- **Negative Space & Breathing Room:** Maximalist detail does not mean uniform clutter noise. Concentrate high-frequency geometric detail in lighted focal islands (shop counter, burst pipe, workbench, rock outcrop) separated by calmer wet reflective planes, shadow pockets, or open sky so the eye reads clear hierarchy.
- **Horizon Sealing:** Never let the bottom edge of a distant building, wall, or terrain mesh float above a bright sky background. Extend distant structures below `y = 0`, place a dark far-ground skirt beneath the horizon, and enclose planar reflective pools with real retaining walls or embankments so the virtual reflection camera never reflects empty void or the unlit back faces of foreground props.

---

## 6. Mandatory Stage 1 Two-Tier Reference Research Protocol

Even when the user provides a plain-English scenario prompt with **zero uploaded images**, Stage 1 must research real-world visual, material, lighting, and physical-motion references for every hero element before writing scene code:

1. **Tier A — Image-Backed References (preferred when obtainable):** Save user-supplied images or verified downloaded reference photos into the scene's offline `refs/` directory (never bundled into `dist/index.html`) so `verify-webgpu.mjs` emits side-by-side `refdiff-*.png` comparison strips for the Stage 3 Art Director critic.
2. **Tier B — Quantitative Target Specs Fallback (`refs/design-notes.md`):** Whenever running in text-search-only or offline environments without local reference images, record concrete quantitative targets in `refs/design-notes.md` for every hero element:
   - Exact real-world geometry proportions & botanical/architectural species anatomy,
   - Calibrated albedo hex/sRGB ranges, dry vs wet roughness ranges, and normal relief scale,
   - Key/fill/rim Kelvin temperatures, sun elevation, fog start/height/density, and tone mapper (`AgX` vs `ACES`),
   - Physical motion frequencies (wind gust cadence, water flow velocity, flame curl rate, gait speed).
   `verify-webgpu.mjs` reports `referenceMode: "quantitative-design-notes"`, and the Stage 3 Art Director critic audits renders directly against `refs/design-notes.md`.

