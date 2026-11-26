/*  RadialGlassWaves.jsx  —  After Effects 2026
    -------------------------------------------------------------------------
    Concentric glass rings that emit from a point and travel outward (as in
    the desert / moon reference frame). Built to sit over footage you will
    swap later, so the ring element lives on its own TRANSPARENT comp.

    Creates:
      PRE_RadialWaves       ring element only, transparent background (render this for alpha)
      PRE_WaveDisplaceMap   grey-based map of the same rings (drives the refraction)
      MAIN_Preview          your footage + glass refraction + rings, for judging the look

    Run: File > Scripts > Run Script File...
    Tip: select a footage item in the Project panel before running and it is
         dropped into MAIN_Preview automatically. Otherwise a placeholder
         solid is used. Replace it with Alt/Option-drag.

    Everything is driven from the CTRL_Waves null inside PRE_RadialWaves:
      move the null to move the emitter; sliders set speed, radii, spacing,
      thickness, rim width, opacity; "Start Empty" makes rings appear from
      nothing at frame 0 instead of starting mid-loop.
    ------------------------------------------------------------------------- */

(function RadialGlassWaves() {

    // =====================================================================
    // CONFIG
    // =====================================================================
    var CONFIG = {
        compWidth:     1920,
        compHeight:    1080,
        pixelAspect:   1,
        fps:           24,
        duration:      12,          // seconds. Seamless loop if a multiple of cycleDuration

        // Emitter centre as a fraction of comp size (reference: the moon)
        centerFrac:    [0.33, 0.27],

        ringCount:     7,           // rings alive at once
        cycleDuration: 4,           // seconds for one ring to travel centre -> edge
        minRadius:     80,          // px, just outside the moon
        maxRadius:     1250,        // px, past the frame edge so rings leave cleanly
        spacingCurve:  1.6,         // >1 = rings bunch near the centre, open up outward
        thickness:     26,          // px, glass body width at mid-travel
        rimWidth:      2.0,         // px, bright edge lines
        bodyOpacity:   22,          // %, the soft glass body
        rimOpacity:    85,          // %, the edge lines
        masterOpacity: 100,         // %
        startEmpty:    false,       // true = no rings on frame 0, they emit in

        // Per-ring variation so the set doesn't read as a uniform stagger.
        // Lengths must be >= ringCount.
        thicknessVar:  [1.00, 0.55, 1.35, 0.75, 1.15, 0.65, 1.25, 0.9, 1.05, 0.7],
        phaseJitter:   [0.00, 0.12, -0.08, 0.15, -0.05, 0.09, -0.12, 0.06, -0.1, 0.04],

        // Glass shading (Bevel Alpha). Light from the sun, upper right.
        bevelThickness: 3.5,
        lightAngle:     -55,        // degrees
        lightIntensity: 0.55,
        softness:       0.8,        // px blur on the rings

        // Organic warp so rings aren't CAD-perfect circles
        warpAmount:     6,
        warpSize:       140,
        warpEvolveSpeed: 30,        // degrees per second

        // Refraction in MAIN_Preview
        refractAmount:  28,         // px max displacement
        mapBlur:        10,

        addToRenderQueue: true,
        outputTemplate:   "High Quality with Alpha"   // built-in: ProRes 4444, RGB + Alpha
    };

    // Names (expressions reference these, keep in sync if renamed)
    var N_CTRL = "CTRL_Waves";

    // Label colours
    var LBL_CTRL = 2, LBL_SHAPE = 8, LBL_ADJ = 5, LBL_PRECOMP = 15, LBL_FOOT = 13;

    // =====================================================================
    // HELPERS
    // =====================================================================
    function addSlider(layer, name, val) {
        var fx = layer.property("ADBE Effect Parade").addProperty("ADBE Slider Control");
        fx.name = name;
        fx.property("ADBE Slider Control-0001").setValue(val);
        return fx;
    }
    function addCheckbox(layer, name, on) {
        var fx = layer.property("ADBE Effect Parade").addProperty("ADBE Checkbox Control");
        fx.name = name;
        fx.property("ADBE Checkbox Control-0001").setValue(on ? 1 : 0);
        return fx;
    }
    function addEffect(layer, matchName) {
        return layer.property("ADBE Effect Parade").addProperty(matchName);
    }

    // Shared expression header: computes p (0..1 travel), r (radius), w (body width)
    function exprHeader(idx) {
        var N = CONFIG.ringCount;
        var tv = CONFIG.thicknessVar[idx];
        var jit = CONFIG.phaseJitter[idx];
        return [
            'var c = thisComp.layer("' + N_CTRL + '");',
            'var T = Math.max(0.1, c.effect("Cycle Duration (s)")(1));',
            'var u = time / T + (' + idx + ' + ' + jit + ') / ' + N + ';',
            'var p = u % 1; if (p < 0) p += 1;',
            // "Start Empty": hide a ring until it completes its first wrap back to the centre
            'var u0 = (' + idx + ' + ' + jit + ') / ' + N + ';',
            'var born = (c.effect("Start Empty")(1) == 0) || (u0 == 0) || (Math.floor(u) > Math.floor(u0));',
            'var r = linear(Math.pow(p, c.effect("Spacing Curve")(1)), 0, 1, c.effect("Min Radius")(1), c.effect("Max Radius")(1));',
            'var w = c.effect("Thickness")(1) * ' + tv + ' * linear(p, 0, 1, 0.45, 1.6);'
        ].join("\n");
    }

    function buildRing(comp, idx) {
        var lyr = comp.layers.addShape();
        lyr.name = "SHP_Ring_" + (idx < 9 ? "0" : "") + (idx + 1);
        lyr.label = LBL_SHAPE;
        lyr.motionBlur = true;

        var root = lyr.property("ADBE Root Vectors Group");
        var H = exprHeader(idx);

        // name, radius offset expr, width expr, opacity
        var parts = [
            ["Body",      "r",                                  "w",                              CONFIG.bodyOpacity],
            ["Rim_Outer", "r + w / 2",                          'c.effect("Rim Width")(1)',       CONFIG.rimOpacity],
            ["Rim_Inner", "Math.max(0, r - w / 2)",             'c.effect("Rim Width")(1) * 0.7', CONFIG.rimOpacity * 0.6]
        ];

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
            st.property("ADBE Vector Stroke Width").expression =
                H + "\n" + parts[k][2] + ";";
        }

        var tr = lyr.property("ADBE Transform Group");
        tr.property("ADBE Position").expression =
            'thisComp.layer("' + N_CTRL + '").transform.position;';
        tr.property("ADBE Opacity").expression =
            H + "\n" +
            "if (!born) 0; else {\n" +
            "  var f = Math.min(linear(p, 0, 0.10, 0, 1), linear(p, 0.55, 1, 1, 0));\n" +
            '  f * c.effect("Opacity")(1);\n' +
            "}";

        // Glass shading: lit edge toward the sun, shadow edge away
        var bev = addEffect(lyr, "ADBE Bevel Alpha");
        bev.property(1).setValue(CONFIG.bevelThickness);   // Edge Thickness
        bev.property(2).setValue(CONFIG.lightAngle);       // Light Angle
        bev.property(4).setValue(CONFIG.lightIntensity);   // Light Intensity

        var blur = addEffect(lyr, "ADBE Gaussian Blur 2");
        blur.property(1).setValue(CONFIG.softness);        // Blurriness

        return lyr;
    }

    // =====================================================================
    // BUILD
    // =====================================================================
    app.beginUndoGroup("Radial Glass Waves");
    try {
        var proj = app.project || app.newProject();

        // Grab a selected footage item for the preview comp, if any
        var footageItem = null;
        var sel = proj.selection;
        for (var s = 0; s < sel.length; s++) {
            if (sel[s] instanceof FootageItem && sel[s].hasVideo) { footageItem = sel[s]; break; }
        }

        if (CONFIG.thicknessVar.length < CONFIG.ringCount || CONFIG.phaseJitter.length < CONFIG.ringCount) {
            throw new Error("CONFIG.thicknessVar and CONFIG.phaseJitter need at least ringCount entries.");
        }

        var folder = proj.items.addFolder("RadialGlassWaves");
        var W = CONFIG.compWidth, Hh = CONFIG.compHeight;

        // ---------- PRE_RadialWaves (alpha element) ----------
        var waves = proj.items.addComp("PRE_RadialWaves", W, Hh, CONFIG.pixelAspect, CONFIG.duration, CONFIG.fps);
        waves.parentFolder = folder;
        waves.bgColor = [0, 0, 0];      // never rendered: output is RGB + Alpha
        waves.motionBlur = true;
        waves.shutterAngle = 180;

        for (var i = CONFIG.ringCount - 1; i >= 0; i--) buildRing(waves, i);

        // Organic warp over the whole ring set
        var warp = waves.layers.addSolid([1, 1, 1], "ADJ_Warp", W, Hh, CONFIG.pixelAspect, CONFIG.duration);
        warp.adjustmentLayer = true;
        warp.label = LBL_ADJ;
        var td = addEffect(warp, "ADBE Turbulent Displace");
        td.property(2).setValue(CONFIG.warpAmount);        // Amount
        td.property(3).setValue(CONFIG.warpSize);          // Size
        td.property(6).expression =                        // Evolution
            'time * thisComp.layer("' + N_CTRL + '").effect("Warp Evolve (deg/s)")(1);';
        td.property(2).expression =
            'thisComp.layer("' + N_CTRL + '").effect("Warp Amount")(1);';

        // Controller (on top)
        var ctrl = waves.layers.addNull(CONFIG.duration);
        ctrl.name = N_CTRL;
        ctrl.label = LBL_CTRL;
        ctrl.property("ADBE Transform Group").property("ADBE Position")
            .setValue([W * CONFIG.centerFrac[0], Hh * CONFIG.centerFrac[1]]);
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

        // ---------- PRE_WaveDisplaceMap ----------
        var mapComp = proj.items.addComp("PRE_WaveDisplaceMap", W, Hh, CONFIG.pixelAspect, CONFIG.duration, CONFIG.fps);
        mapComp.parentFolder = folder;
        var grey = mapComp.layers.addSolid([0.5, 0.5, 0.5], "SOL_NeutralGrey", W, Hh, CONFIG.pixelAspect, CONFIG.duration);
        grey.label = LBL_ADJ;
        var mapRings = mapComp.layers.add(waves);
        mapRings.label = LBL_PRECOMP;
        var mb = addEffect(mapRings, "ADBE Gaussian Blur 2");
        mb.property(1).setValue(CONFIG.mapBlur);

        // ---------- MAIN_Preview ----------
        var main = proj.items.addComp("MAIN_Preview", W, Hh, CONFIG.pixelAspect, CONFIG.duration, CONFIG.fps);
        main.parentFolder = folder;
        main.motionBlur = true;

        var foot;
        if (footageItem) {
            foot = main.layers.add(footageItem);
            foot.name = "VID_Footage";
        } else {
            foot = main.layers.addSolid([0.42, 0.45, 0.52], "VID_Footage_REPLACE_ME", W, Hh, CONFIG.pixelAspect, CONFIG.duration);
        }
        foot.label = LBL_FOOT;

        var mapLayer = main.layers.add(mapComp);       // index 1 for now
        mapLayer.name = "MAP_WaveDisplace";
        mapLayer.enabled = false;                       // hidden, only feeds the displacement
        mapLayer.label = LBL_PRECOMP;

        var refr = main.layers.addSolid([1, 1, 1], "ADJ_GlassRefraction", W, Hh, CONFIG.pixelAspect, CONFIG.duration);
        refr.adjustmentLayer = true;
        refr.label = LBL_ADJ;
        refr.moveBefore(main.layer(foot.index));        // sits directly above the footage
        var dm = addEffect(refr, "ADBE Displacement Map");
        dm.property(1).setValue(mapLayer.index);        // Displacement Map Layer
        dm.property(2).setValue(5);                     // Horizontal: Luminance
        dm.property(3).setValue(CONFIG.refractAmount);  // Max Horizontal
        dm.property(4).setValue(5);                     // Vertical: Luminance
        dm.property(5).setValue(CONFIG.refractAmount);  // Max Vertical
        dm.property(6).setValue(1);                     // Center map
        dm.property(7).setValue(1);                     // Wrap pixels around (no edge tearing)

        var top = main.layers.add(waves);
        top.name = "PRE_RadialWaves";
        top.label = LBL_PRECOMP;
        top.moveToBeginning();

        // ---------- Render queue: alpha element ----------
        var rqNote = "";
        if (CONFIG.addToRenderQueue) {
            var rq = proj.renderQueue.items.add(waves);
            try {
                rq.outputModule(1).applyTemplate(CONFIG.outputTemplate);
                rqNote = "PRE_RadialWaves queued with '" + CONFIG.outputTemplate + "'.";
            } catch (tplErr) {
                rqNote = "PRE_RadialWaves queued, but template '" + CONFIG.outputTemplate +
                         "' was not found. Set Output Module to ProRes 4444 (or PNG sequence), Channels: RGB + Alpha.";
            }
        }

        main.openInViewer();
        alert("Radial Glass Waves built.\n\n" +
              "Alpha element: PRE_RadialWaves\n" +
              "Look check:    MAIN_Preview\n" +
              "Controls:      CTRL_Waves (inside PRE_RadialWaves)\n\n" + rqNote);

    } catch (e) {
        alert("RadialGlassWaves error (line " + e.line + "):\n" + e.toString());
    } finally {
        app.endUndoGroup();
    }
})();
