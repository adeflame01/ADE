/*  RadialGlassWaves.jsx  —  After Effects 2026
    -------------------------------------------------------------------------
    Concentric glass rings that emit from the moon and travel outward,
    bending the footage behind them like glass.

    Matched to: 04528529-1126-2_PT_B.mp4 (1920x1080, 23.976 fps, 24 frames).
    The moon was tracked frame by frame (camera tilts up, the moon drops
    from y -11 to y 282), so the emitter is keyframed to sit on it.

    Creates (folder "RadialGlassWaves"):
      MAIN_RadialWaves      footage + glass refraction + rings   (final look)
      PRE_RadialWaves       ring element only, TRANSPARENT       (render for alpha)
      PRE_WaveMatte         solid ring bands, drives where the refraction happens
      PRE_WaveDisplaceMap   radial direction map (neutral grey outside the rings)

    Footage: the script uses, in order,
      1. a footage item selected in the Project panel,
      2. CONFIG.footageName sitting next to this script,
      3. a file dialog.

    Needs assets/RadialDirectionField.png next to this script (shipped with it).

    Controls: CTRL_Waves null inside PRE_RadialWaves. Its position carries
    the moon track keyframes; sliders set speed, radii, spacing, thickness,
    rim width, opacity, warp; "Start Empty" emits rings from nothing at frame 0.
    Refraction strength: ADJ_GlassRefraction > Displacement Map in MAIN.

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

        ringCount:     7,           // rings alive at once
        cycleDuration: 2.0,         // s for one ring to travel centre -> edge (clip is 1 s)
        minRadius:     80,          // px, just outside the moon (moon radius ~70)
        maxRadius:     1250,        // px, past the frame corner so rings exit cleanly
        spacingCurve:  1.6,         // >1 = rings bunch near the moon, open up outward
        thickness:     16,          // px, glass band width at mid-travel (fine lines)
        rimWidth:      1.2,         // px, bright edge lines
        bodyOpacity:   14,          // %, faint frosted body (the refraction does the real work)
        rimOpacity:    80,          // %
        masterOpacity: 100,         // %
        startEmpty:    false,

        // Per-ring variation so it doesn't read as a uniform stagger (>= ringCount entries)
        thicknessVar:  [1.00, 0.55, 1.35, 0.75, 1.15, 0.65, 1.25, 0.9, 1.05, 0.7],
        phaseJitter:   [0.00, 0.12, -0.08, 0.15, -0.05, 0.09, -0.12, 0.06, -0.1, 0.04],

        // Glass shading (Bevel Alpha). Sun is upper right in this shot.
        bevelThickness: 1.5,
        lightAngle:     -55,
        lightIntensity: 0.55,
        softness:       0.5,

        // Organic warp so rings aren't CAD-perfect
        warpAmount:      6,
        warpSize:        140,
        warpEvolveSpeed: 30,        // deg/s

        // Refraction
        refractAmount:  22,         // px. Negative flips the bend direction
        mapBlur:        3,          // px, softens the band edges of the bend

        addToRenderQueue: true,
        alphaTemplate:    "High Quality with Alpha"   // ProRes 4444, RGB + Alpha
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

    // Shared expression header: p (0..1 travel), r (radius), w (band width), born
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
            'var w = c.effect("Thickness")(1) * ' + tv + ' * linear(p, 0, 1, 0.45, 1.6);'
        ].join("\n");
    }

    // matte = true: one opaque band, no rims/shading (drives the refraction)
    function buildRing(comp, idx, matte) {
        var lyr = comp.layers.addShape();
        lyr.name = (matte ? "MTE_Ring_" : "SHP_Ring_") + (idx < 9 ? "0" : "") + (idx + 1);
        lyr.label = LBL_SHAPE;
        lyr.motionBlur = true;

        var root = lyr.property("ADBE Root Vectors Group");
        var H = exprHeader(idx);
        var parts = matte ?
            [["Band", "r", "w", 100]] :
            [["Body",      "r",                      "w",                              CONFIG.bodyOpacity],
             ["Rim_Outer", "r + w / 2",              'c.effect("Rim Width")(1)',       CONFIG.rimOpacity],
             ["Rim_Inner", "Math.max(0, r - w / 2)", 'c.effect("Rim Width")(1) * 0.7', CONFIG.rimOpacity * 0.6]];

        for (var k = 0; k < parts.length; k++) {
            var grp = root.addProperty("ADBE Vector Group");
            grp.name = parts[k][0];
            var vecs = grp.property("ADBE Vectors Group");
            var ell = vecs.addProperty("ADBE Vector Shape - Ellipse");
            ell.property("ADBE Vector Ellipse Size").expression =
                H + "\nvar rr = " + parts[k][1] + ";\n[rr * 2, rr * 2];";
            var st = vecs.addProperty("ADBE Vector Graphic - Stroke");
            st.property("ADBE Vector Stroke Color").setValue([1, 1, 1]);
            st.property("ADBE Vector Stroke Opacity").setValue(parts[k][3]);
            st.property("ADBE Vector Stroke Width").expression = H + "\n" + parts[k][2] + ";";
        }

        var tr = lyr.property("ADBE Transform Group");
        tr.property("ADBE Position").expression = CTRL_REF + ".transform.position;";
        tr.property("ADBE Opacity").expression =
            H + "\n" +
            "if (!born) 0; else {\n" +
            "  var f = Math.min(linear(p, 0, 0.10, 0, 1), linear(p, 0.55, 1, 1, 0));\n" +
            '  f * c.effect("Opacity")(1);\n' +
            "}";

        if (!matte) {
            var bev = fx(lyr, "ADBE Bevel Alpha");
            bev.property(1).setValue(CONFIG.bevelThickness);   // Edge Thickness
            bev.property(2).setValue(CONFIG.lightAngle);       // Light Angle
            bev.property(4).setValue(CONFIG.lightIntensity);   // Light Intensity
            var bl = fx(lyr, "ADBE Gaussian Blur 2");
            bl.property(1).setValue(CONFIG.softness);          // Blurriness
        }
        return lyr;
    }

    function addWarp(comp, W, H, dur) {
        var a = comp.layers.addSolid([1, 1, 1], "ADJ_Warp", W, H, 1, dur);
        a.adjustmentLayer = true;
        a.label = LBL_ADJ;
        var td = fx(a, "ADBE Turbulent Displace");
        td.property(3).setValue(CONFIG.warpSize);                                      // Size
        td.property(2).expression = CTRL_REF + '.effect("Warp Amount")(1);';           // Amount
        td.property(6).expression = "time * " + CTRL_REF + '.effect("Warp Evolve (deg/s)")(1);'; // Evolution
        return a;
    }

    // =====================================================================
    // BUILD
    // =====================================================================
    app.beginUndoGroup("Radial Glass Waves");
    try {
        var proj = app.project || app.newProject();
        if (CONFIG.thicknessVar.length < CONFIG.ringCount || CONFIG.phaseJitter.length < CONFIG.ringCount) {
            throw new Error("CONFIG.thicknessVar and CONFIG.phaseJitter need at least ringCount entries.");
        }

        // ---------- Footage ----------
        var foot = null, s;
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

        // ---------- PRE_RadialWaves (alpha element + controller) ----------
        var waves = proj.items.addComp(N_WAVES, W, Hh, PA, DUR, FPS);
        waves.parentFolder = folder;
        waves.motionBlur = true;
        waves.shutterAngle = 180;

        for (var i = CONFIG.ringCount - 1; i >= 0; i--) buildRing(waves, i, false);
        addWarp(waves, W, Hh, DUR);

        var ctrl = waves.layers.addNull(DUR);
        ctrl.name = N_CTRL;
        ctrl.label = LBL_CTRL;
        addSlider(ctrl, "Cycle Duration (s)", CONFIG.cycleDuration);
        addSlider(ctrl, "Min Radius", CONFIG.minRadius);
        addSlider(ctrl, "Max Radius", CONFIG.maxRadius);
        addSlider(ctrl, "Spacing Curve", CONFIG.spacingCurve);
        addSlider(ctrl, "Thickness", CONFIG.thickness);
        addSlider(ctrl, "Rim Width", CONFIG.rimWidth);
        addSlider(ctrl, "Opacity", CONFIG.masterOpacity);
        addSlider(ctrl, "Warp Amount", CONFIG.warpAmount);
        addSlider(ctrl, "Warp Evolve (deg/s)", CONFIG.warpEvolveSpeed);
        addCheckbox(ctrl, "Start Empty", CONFIG.startEmpty);

        // Moon track -> emitter position keyframes (linear, as tracked)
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

        // ---------- PRE_WaveMatte (opaque bands, same motion + warp) ----------
        var matteComp = proj.items.addComp("PRE_WaveMatte", W, Hh, PA, DUR, FPS);
        matteComp.parentFolder = folder;
        matteComp.motionBlur = true;
        for (i = CONFIG.ringCount - 1; i >= 0; i--) buildRing(matteComp, i, true);
        addWarp(matteComp, W, Hh, DUR);

        // ---------- PRE_WaveDisplaceMap (radial vectors inside the bands) ----------
        var mapComp = proj.items.addComp("PRE_WaveDisplaceMap", W, Hh, PA, DUR, FPS);
        mapComp.parentFolder = folder;
        var grey = mapComp.layers.addSolid([0.5, 0.5, 0.5], "SOL_NeutralGrey", W, Hh, PA, DUR);
        grey.label = LBL_MAP;

        var fieldFile = File(scriptFolder().fsName + "/" + CONFIG.fieldImage);
        var radial = fieldFile.exists;
        var mapNote = "";
        if (radial) {
            var fieldItem = proj.importFile(new ImportOptions(fieldFile));
            fieldItem.parentFolder = folder;
            var field = mapComp.layers.add(fieldItem);
            field.name = "MAP_RadialField";
            field.label = LBL_MAP;
            var ftr = field.property("ADBE Transform Group");
            ftr.property("ADBE Scale").setValue([200, 200]);          // 2048 px image -> 4096 px coverage
            ftr.property("ADBE Position").expression = CTRL_REF + ".transform.position;";

            var mLayer = mapComp.layers.add(matteComp);
            mLayer.name = "MTE_Bands";
            mLayer.label = LBL_PRECOMP;
            var mb = fx(mLayer, "ADBE Gaussian Blur 2");
            mb.property(1).setValue(CONFIG.mapBlur);
            field.setTrackMatte(mLayer, TrackMatteType.ALPHA);
            mLayer.enabled = false;                                   // matte only, never seen
        } else {
            // Fallback: luminance bands (diagonal bend instead of radial)
            var mLayer2 = mapComp.layers.add(matteComp);
            mLayer2.name = "MTE_Bands";
            var mb2 = fx(mLayer2, "ADBE Gaussian Blur 2");
            mb2.property(1).setValue(CONFIG.mapBlur);
            mLayer2.opacity.setValue(50);
            mapNote = "\n\nassets/RadialDirectionField.png not found: refraction falls back to a diagonal bend.";
        }

        // ---------- MAIN_RadialWaves ----------
        var main = proj.items.addComp("MAIN_RadialWaves", W, Hh, PA, DUR, FPS);
        main.parentFolder = folder;
        main.motionBlur = true;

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

        var refr = main.layers.addSolid([1, 1, 1], "ADJ_GlassRefraction", W, Hh, PA, DUR);
        refr.adjustmentLayer = true;
        refr.label = LBL_ADJ;
        refr.moveBefore(vid);
        var dm = fx(refr, "ADBE Displacement Map");
        dm.property(1).setValue(mapLayer.index);          // Displacement Map Layer
        dm.property(2).setValue(radial ? 1 : 5);          // Horizontal: Red (radial) / Luminance
        dm.property(3).setValue(CONFIG.refractAmount);    // Max Horizontal
        dm.property(4).setValue(radial ? 2 : 5);          // Vertical: Green (radial) / Luminance
        dm.property(5).setValue(CONFIG.refractAmount);    // Max Vertical
        dm.property(6).setValue(1);                       // Center Map
        dm.property(7).setValue(1);                       // Wrap Pixels Around

        var top = main.layers.add(waves);
        top.name = "PRE_RadialWaves";
        top.label = LBL_PRECOMP;
        top.moveToBeginning();

        // ---------- Render queue ----------
        var rqNote = "";
        if (CONFIG.addToRenderQueue) {
            proj.renderQueue.items.add(main);
            var rq = proj.renderQueue.items.add(waves);
            try {
                rq.outputModule(1).applyTemplate(CONFIG.alphaTemplate);
                rqNote = "\n\nQueued: MAIN_RadialWaves (default output) and PRE_RadialWaves ('" + CONFIG.alphaTemplate + "').";
            } catch (tplErr) {
                rqNote = "\n\nQueued both comps. Template '" + CONFIG.alphaTemplate +
                         "' not found: set PRE_RadialWaves to ProRes 4444 or PNG, Channels RGB + Alpha.";
            }
        }

        main.openInViewer();
        alert("Radial Glass Waves built." +
              (foot ? "" : "\n\nNo footage found: replace VID_Footage_REPLACE_ME.") +
              mapNote + rqNote);

    } catch (e) {
        alert("RadialGlassWaves error (line " + e.line + "):\n" + e.toString());
    } finally {
        app.endUndoGroup();
    }
})();
