/*  RadialGlassWaves.jsx  —  After Effects 2026
    -------------------------------------------------------------------------
    Sound-wave distortion: invisible pressure waves emit from the moon and
    ripple the footage as they pass. No drawn lines; each wave is one
    wavelength that pushes the image outward on its leading half and pulls
    it inward on its trailing half.

    Matched to: 04528529-1126-2_PT_B.mp4 (1920x1080, 23.976 fps, 24 frames).
    The moon was tracked frame by frame (camera tilts up, the moon drops
    from y -11 to y 282), so the emitter is keyframed to sit on it.

    Creates (folder "RadialGlassWaves"):
      MAIN_RadialWaves      footage + sound-wave distortion           (final)
      PRE_WaveDisplaceMap   the distortion as a colour map            (reusable pass)
      PRE_WaveMattePush     leading half of each wave
      PRE_WaveMattePull     trailing half of each wave
      PRE_RadialWaves       controller + optional visible guide rings (off by default)

    Footage: the script uses, in order,
      1. a footage item selected in the Project panel,
      2. CONFIG.footageName sitting next to this script,
      3. a file dialog.

    Needs assets/RadialDirectionField.png next to this script (shipped with it).

    Controls: CTRL_Waves null inside PRE_RadialWaves. Its position carries the
    moon track; sliders set speed, radii, spacing, wavelength, warp; "Start
    Empty" emits waves from nothing at frame 0.
    Distortion strength: ADJ_SoundWave > Displacement Map > Max Horizontal /
    Max Vertical in MAIN_RadialWaves.

    Swapping the video: drop new footage under ADJ_SoundWave in MAIN, or render
    PRE_WaveDisplaceMap and use it as the map in a Displacement Map effect
    (Horizontal: Red, Vertical: Green, Center Map) on any footage.

    Run: File > Scripts > Run Script File...
    ------------------------------------------------------------------------- */

(function RadialGlassWaves() {

    // =====================================================================
    // CONFIG
    // =====================================================================
    var CONFIG = {
        footageName:   "04528529-1126-2_PT_B.mp4",
        fieldImage:    "assets/RadialDirectionField.png",   // relative to this script

        // Used only if no footage is found
        compWidth:     1920,
        compHeight:    1080,
        fps:           23.976,
        duration:      1.001,

        // Moon track, footage pixels, one point per frame from frame 0.
        // Frames 0-1: moon is off the top edge, values extrapolated from frames 2-5.
        track: [
            [631, -11], [632, 10], [633, 31], [634, 52], [634.5, 74.5], [636.5, 93.5],
            [636.5, 112.5], [637.5, 130.5], [638.5, 148.5], [639.5, 163.5], [640, 193], [641, 207],
            [642, 219], [642, 230], [643, 240], [643, 248], [643, 255], [644, 261],
            [644, 266], [644, 271], [644, 274], [644, 277], [645, 280], [645, 282]
        ],
        trackFps:      24000 / 1001,
        emitterOffset: [0, 0],      // px nudge from moon centre (e.g. [20, 0] for the speaker cone)

        ringCount:     7,           // waves alive at once
        cycleDuration: 2.0,         // s for one wave to travel centre -> edge (clip is 1 s)
        minRadius:     80,          // px, just outside the moon (moon radius ~70)
        maxRadius:     1250,        // px, past the frame corner so waves exit cleanly
        spacingCurve:  1.6,         // >1 = waves bunch near the moon, open up outward
        wavelength:    70,          // px, width of one wave at mid-travel
        strength:      11,          // px, max push. Negative flips push/pull
        waveSoftness:  10,          // px blur on the wave profile (rounder = more sine-like)
        masterOpacity: 100,         // %, scales all waves

        startEmpty:    false,
        showGuideRings: false,      // true = also draw thin rings (for lining up only)

        // Per-wave variation so it doesn't read as a uniform stagger (>= ringCount entries)
        thicknessVar:  [1.00, 0.55, 1.35, 0.75, 1.15, 0.65, 1.25, 0.9, 1.05, 0.7],
        phaseJitter:   [0.00, 0.12, -0.08, 0.15, -0.05, 0.09, -0.12, 0.06, -0.1, 0.04],

        // Organic warp so wavefronts aren't perfect circles
        warpAmount:      6,
        warpSize:        140,
        warpEvolveSpeed: 30,        // deg/s

        addToRenderQueue: true,
        mapTemplate:      "Lossless"     // for the reusable displacement-map pass
    };

    // Names referenced by expressions. Keep in sync if renamed.
    var N_WAVES = "PRE_RadialWaves";
    var N_CTRL  = "CTRL_Waves";
    var CTRL_REF = 'comp("' + N_WAVES + '").layer("' + N_CTRL + '")';

    var LBL_CTRL = 2, LBL_SHAPE = 8, LBL_ADJ = 5, LBL_PRECOMP = 15, LBL_FOOT = 13, LBL_MAP = 11;

    // =====================================================================
    // HELPERS
    // =====================================================================
    function fx(layer, matchName) {
        return layer.property("ADBE Effect Parade").addProperty(matchName);
    }
    function addSlider(layer, name, val) {
        var e = fx(layer, "ADBE Slider Control");
        e.name = name;
        e.property("ADBE Slider Control-0001").setValue(val);
    }
    function addCheckbox(layer, name, on) {
        var e = fx(layer, "ADBE Checkbox Control");
        e.name = name;
        e.property("ADBE Checkbox Control-0001").setValue(on ? 1 : 0);
    }
    function scriptFolder() {
        return File($.fileName).parent;
    }

    // Shared expression header: p (0..1 travel), r (radius), w (wavelength), born
    function exprHeader(idx) {
        var N = CONFIG.ringCount, tv = CONFIG.thicknessVar[idx], jit = CONFIG.phaseJitter[idx];
        return [
            "var c = " + CTRL_REF + ";",
            'var T = Math.max(0.1, c.effect("Cycle Duration (s)")(1));',
            "var u0 = (" + idx + " + " + jit + ") / " + N + ";",
            "var u = time / T + u0;",
            "var p = u % 1; if (p < 0) p += 1;",
            'var born = (c.effect("Start Empty")(1) == 0) || (u0 == 0) || (Math.floor(u) > Math.floor(u0));',
            'var r = linear(Math.pow(p, c.effect("Spacing Curve")(1)), 0, 1, c.effect("Min Radius")(1), c.effect("Max Radius")(1));',
            'var w = c.effect("Wavelength")(1) * ' + tv + ' * linear(p, 0, 1, 0.45, 1.6);'
        ].join("\n");
    }

    // mode: "push" = outer half of the wave, "pull" = inner half, "guide" = thin visible line
    function buildRing(comp, idx, mode) {
        var lyr = comp.layers.addShape();
        var prefix = { push: "MTE_Push_", pull: "MTE_Pull_", guide: "SHP_Guide_" }[mode];
        lyr.name = prefix + (idx < 9 ? "0" : "") + (idx + 1);
        lyr.label = LBL_SHAPE;
        lyr.motionBlur = true;

        var H = exprHeader(idx);
        var radiusExpr, widthExpr, strokeOpacity;
        if (mode === "push")      { radiusExpr = "r + w / 4";              widthExpr = "w / 2"; strokeOpacity = 100; }
        else if (mode === "pull") { radiusExpr = "Math.max(0, r - w / 4)"; widthExpr = "w / 2"; strokeOpacity = 100; }
        else                      { radiusExpr = "r";                      widthExpr = "1.2";   strokeOpacity = 60;  }

        var grp = lyr.property("ADBE Root Vectors Group").addProperty("ADBE Vector Group");
        grp.name = "Wave";
        var vecs = grp.property("ADBE Vectors Group");
        var ell = vecs.addProperty("ADBE Vector Shape - Ellipse");
        ell.property("ADBE Vector Ellipse Size").expression =
            H + "\nvar rr = " + radiusExpr + ";\n[rr * 2, rr * 2];";
        var st = vecs.addProperty("ADBE Vector Graphic - Stroke");
        st.property("ADBE Vector Stroke Color").setValue([1, 1, 1]);
        st.property("ADBE Vector Stroke Opacity").setValue(strokeOpacity);
        st.property("ADBE Vector Stroke Width").expression = H + "\n" + widthExpr + ";";

        var tr = lyr.property("ADBE Transform Group");
        tr.property("ADBE Position").expression = CTRL_REF + ".transform.position;";
        // Amplitude envelope: swell in near the moon, die away as the wave spreads
        tr.property("ADBE Opacity").expression =
            H + "\n" +
            "if (!born) 0; else {\n" +
            "  var f = Math.min(linear(p, 0, 0.10, 0, 1), linear(p, 0.55, 1, 1, 0));\n" +
            '  f * c.effect("Strength %")(1);\n' +
            "}";
        return lyr;
    }

    function addWarp(comp, W, H, dur) {
        var a = comp.layers.addSolid([1, 1, 1], "ADJ_Warp", W, H, 1, dur);
        a.adjustmentLayer = true;
        a.label = LBL_ADJ;
        var td = fx(a, "ADBE Turbulent Displace");
        td.property(3).setValue(CONFIG.warpSize);                                                  // Size
        td.property(2).expression = CTRL_REF + '.effect("Warp Amount")(1);';                       // Amount
        td.property(6).expression = "time * " + CTRL_REF + '.effect("Warp Evolve (deg/s)")(1);';   // Evolution
        return a;
    }

    function makeComp(proj, folder, name, W, H, PA, DUR, FPS) {
        var c = proj.items.addComp(name, W, H, PA, DUR, FPS);
        c.parentFolder = folder;
        c.motionBlur = true;
        c.shutterAngle = 180;
        return c;
    }

    // =====================================================================
    // BUILD
    // =====================================================================
    app.beginUndoGroup("Radial Sound Waves");
    try {
        var proj = app.project || app.newProject();
        if (CONFIG.thicknessVar.length < CONFIG.ringCount || CONFIG.phaseJitter.length < CONFIG.ringCount) {
            throw new Error("CONFIG.thicknessVar and CONFIG.phaseJitter need at least ringCount entries.");
        }
        var fieldFile = File(scriptFolder().fsName + "/" + CONFIG.fieldImage);
        if (!fieldFile.exists) {
            throw new Error("Missing " + CONFIG.fieldImage + " next to this script. It sets the push direction of the waves.");
        }

        // ---------- Footage ----------
        var foot = null, s, i;
        for (s = 0; s < proj.selection.length; s++) {
            if (proj.selection[s] instanceof FootageItem && proj.selection[s].hasVideo) { foot = proj.selection[s]; break; }
        }
        if (!foot) {
            var f = File(scriptFolder().fsName + "/" + CONFIG.footageName);
            if (!f.exists) f = File.openDialog("Select the footage (" + CONFIG.footageName + ")");
            if (f && f.exists) foot = proj.importFile(new ImportOptions(f));
        }

        var W   = foot ? foot.width : CONFIG.compWidth;
        var Hh  = foot ? foot.height : CONFIG.compHeight;
        var PA  = foot ? foot.pixelAspect : 1;
        var FPS = foot ? foot.frameRate : CONFIG.fps;
        var DUR = foot ? foot.duration : CONFIG.duration;

        var folder = proj.items.addFolder("RadialGlassWaves");
        if (foot) foot.parentFolder = folder;

        // ---------- PRE_RadialWaves: controller (+ optional guide rings) ----------
        var waves = makeComp(proj, folder, N_WAVES, W, Hh, PA, DUR, FPS);
        for (i = CONFIG.ringCount - 1; i >= 0; i--) buildRing(waves, i, "guide");

        var ctrl = waves.layers.addNull(DUR);
        ctrl.name = N_CTRL;
        ctrl.label = LBL_CTRL;
        addSlider(ctrl, "Cycle Duration (s)", CONFIG.cycleDuration);
        addSlider(ctrl, "Min Radius", CONFIG.minRadius);
        addSlider(ctrl, "Max Radius", CONFIG.maxRadius);
        addSlider(ctrl, "Spacing Curve", CONFIG.spacingCurve);
        addSlider(ctrl, "Wavelength", CONFIG.wavelength);
        addSlider(ctrl, "Strength %", CONFIG.masterOpacity);
        addSlider(ctrl, "Warp Amount", CONFIG.warpAmount);
        addSlider(ctrl, "Warp Evolve (deg/s)", CONFIG.warpEvolveSpeed);
        addCheckbox(ctrl, "Start Empty", CONFIG.startEmpty);

        // Moon track -> emitter keyframes (linear, as tracked)
        var pos = ctrl.property("ADBE Transform Group").property("ADBE Position");
        var times = [], vals = [];
        for (var t = 0; t < CONFIG.track.length; t++) {
            times.push(t / CONFIG.trackFps);
            vals.push([CONFIG.track[t][0] + CONFIG.emitterOffset[0], CONFIG.track[t][1] + CONFIG.emitterOffset[1]]);
        }
        pos.setValuesAtTimes(times, vals);
        for (var k = 1; k <= pos.numKeys; k++) {
            pos.setInterpolationTypeAtKey(k, KeyframeInterpolationType.LINEAR, KeyframeInterpolationType.LINEAR);
        }

        // ---------- Push / pull mattes (same motion + warp) ----------
        var pushComp = makeComp(proj, folder, "PRE_WaveMattePush", W, Hh, PA, DUR, FPS);
        for (i = CONFIG.ringCount - 1; i >= 0; i--) buildRing(pushComp, i, "push");
        addWarp(pushComp, W, Hh, DUR);

        var pullComp = makeComp(proj, folder, "PRE_WaveMattePull", W, Hh, PA, DUR, FPS);
        for (i = CONFIG.ringCount - 1; i >= 0; i--) buildRing(pullComp, i, "pull");
        addWarp(pullComp, W, Hh, DUR);

        // ---------- PRE_WaveDisplaceMap ----------
        // Neutral grey = no movement. Red/green = radial push direction from the moon,
        // inverted inside the pull halves. Blurred mattes round the profile into a sine-like wave.
        var mapComp = makeComp(proj, folder, "PRE_WaveDisplaceMap", W, Hh, PA, DUR, FPS);
        mapComp.motionBlur = false;
        var grey = mapComp.layers.addSolid([0.5, 0.5, 0.5], "SOL_NeutralGrey", W, Hh, PA, DUR);
        grey.label = LBL_MAP;

        var fieldItem = proj.importFile(new ImportOptions(fieldFile));
        fieldItem.parentFolder = folder;

        function addFieldPass(name, matteComp, invert) {
            var field = mapComp.layers.add(fieldItem);
            field.name = name;
            field.label = LBL_MAP;
            var ftr = field.property("ADBE Transform Group");
            ftr.property("ADBE Scale").setValue([200, 200]);   // 2048 px image -> 4096 px coverage
            ftr.property("ADBE Position").expression = CTRL_REF + ".transform.position;";
            if (invert) fx(field, "ADBE Invert");              // reverse the direction for the pull half

            var m = mapComp.layers.add(matteComp);
            m.name = "MTE_" + name;
            m.label = LBL_PRECOMP;
            var mb = fx(m, "ADBE Gaussian Blur 2");
            mb.property(1).expression = CTRL_REF + '.effect("Wave Softness")(1);';
            field.setTrackMatte(m, TrackMatteType.ALPHA);
            m.enabled = false;                                 // matte only, never seen
        }
        addSlider(ctrl, "Wave Softness", CONFIG.waveSoftness);
        addFieldPass("MAP_Pull", pullComp, true);
        addFieldPass("MAP_Push", pushComp, false);

        // ---------- MAIN_RadialWaves ----------
        var main = makeComp(proj, folder, "MAIN_RadialWaves", W, Hh, PA, DUR, FPS);
        var vid;
        if (foot) {
            vid = main.layers.add(foot);
            vid.name = "VID_Footage";
        } else {
            vid = main.layers.addSolid([0.42, 0.45, 0.52], "VID_Footage_REPLACE_ME", W, Hh, PA, DUR);
        }
        vid.label = LBL_FOOT;

        var mapLayer = main.layers.add(mapComp);
        mapLayer.name = "MAP_WaveDisplace";
        mapLayer.enabled = false;               // hidden, only feeds the displacement
        mapLayer.label = LBL_MAP;

        var adj = main.layers.addSolid([1, 1, 1], "ADJ_SoundWave", W, Hh, PA, DUR);
        adj.adjustmentLayer = true;
        adj.label = LBL_ADJ;
        adj.moveBefore(vid);
        var dm = fx(adj, "ADBE Displacement Map");
        dm.property(1).setValue(mapLayer.index);      // Displacement Map Layer
        dm.property(2).setValue(1);                   // Horizontal: Red
        dm.property(3).setValue(CONFIG.strength);     // Max Horizontal
        dm.property(4).setValue(2);                   // Vertical: Green
        dm.property(5).setValue(CONFIG.strength);     // Max Vertical
        dm.property(6).setValue(1);                   // Center Map
        dm.property(7).setValue(1);                   // Wrap Pixels Around

        var guides = main.layers.add(waves);
        guides.name = "GUIDE_Rings";
        guides.label = LBL_PRECOMP;
        guides.enabled = CONFIG.showGuideRings;
        guides.moveToBeginning();

        // ---------- Render queue ----------
        var rqNote = "";
        if (CONFIG.addToRenderQueue) {
            proj.renderQueue.items.add(main);
            var rq = proj.renderQueue.items.add(mapComp);
            try {
                rq.outputModule(1).applyTemplate(CONFIG.mapTemplate);
                rqNote = "\n\nQueued: MAIN_RadialWaves, and PRE_WaveDisplaceMap ('" + CONFIG.mapTemplate + "') as a reusable map.";
            } catch (tplErr) {
                rqNote = "\n\nQueued MAIN_RadialWaves and PRE_WaveDisplaceMap. Template '" + CONFIG.mapTemplate +
                         "' not found: use a lossless codec for the map pass.";
            }
        }

        main.openInViewer();
        alert("Radial sound waves built." +
              (foot ? "" : "\n\nNo footage found: replace VID_Footage_REPLACE_ME.") +
              "\n\nStrength: ADJ_SoundWave > Displacement Map. Wave shape: CTRL_Waves in PRE_RadialWaves." +
              "\nTurn on GUIDE_Rings to see where the waves are." + rqNote);

    } catch (e) {
        alert("RadialGlassWaves error (line " + e.line + "):\n" + e.toString());
    } finally {
        app.endUndoGroup();
    }
})();
