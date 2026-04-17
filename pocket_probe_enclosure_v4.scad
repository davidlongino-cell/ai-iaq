// Pocket Probe Enclosure v4 — Correct geometry
// Main body: holds PCB, open on bottom
// Lid: holds battery, open on top, slides onto bottom of body
//
// PCB:      72.3L x 17.8W x 1.6H mm
// Battery:  52.6L x 17.7W x 14.5H mm
// Comps:    14.5mm tall above PCB
// Connectors on LEFT end
// Extra 12mm width for JST wires

// Select rendered output: "assembly", "body", or "lid"
part = "assembly";

// ── PARAMETERS ────────────────────────────────────────
wall     = 2.0;   // wall thickness
clear    = 0.5;   // fit clearance
comp_h   = 15.0;  // component height above PCB (rounded up)
bat_h    = 15.0;  // battery height (rounded up)
bat_l    = 52.6;  // battery length
bat_w    = 17.7;  // battery width
pcb_l    = 72.3;  // PCB length
pcb_w    = 17.8;  // PCB width
pcb_h    = 1.6;   // PCB thickness
jst_w    = 12.0;  // extra width for JST wires

// ── DERIVED VALUES ────────────────────────────────────
// Internal cavity size — same for both halves
cav_l = pcb_l + clear * 2;           // 73.3mm
cav_w = pcb_w + clear * 2 + jst_w;   // 30.8mm

// External shell size — same for both halves
shell_l = cav_l + wall * 2;          // 77.3mm
shell_w = cav_w + wall * 2;          // 34.8mm

// Body height = wall on top + component space
body_cav_h = comp_h + pcb_h + clear; // 17.1mm cavity
body_h     = body_cav_h + wall;      // 19.1mm total

// Lid height = wall on bottom + battery space
lid_cav_h  = bat_h + clear;          // 15.5mm cavity
lid_h      = lid_cav_h + wall;       // 17.5mm total

echo("Shell L =", shell_l);
echo("Shell W =", shell_w);
echo("Body H  =", body_h);
echo("Lid H   =", lid_h);
echo("Total H =", body_h + lid_h);

// PCB ledge height from bottom of body cavity
ledge_h = 2.0;
ledge_t = 2.0;

// Boss dimensions for screws
boss_r    = 3.0;        // boss outer radius
boss_hole = 1.25;       // M2.5 screw hole radius
boss_h    = body_cav_h; // bosses go full height of body cavity

// ── MAIN BODY ─────────────────────────────────────────
// Solid box, then subtract cavity from bottom,
// subtract connector holes from left wall
module main_body() {
    difference() {

        // 1. Start with solid outer shell
        cube([shell_l, shell_w, body_h]);

        // 2. Subtract internal cavity — enters from BOTTOM (z=0)
        //    Cavity goes from z=0 up to z=body_cav_h
        //    Top wall (body_h - body_cav_h = wall) remains solid
        translate([wall, wall, 0])
            cube([cav_l, cav_w, body_cav_h]);

        // 3. USB-C hole in LEFT wall (x=0 face)
        //    USB-C connector: ~9mm wide, ~3.5mm tall
        //    Position: lower area of left wall, centered on PCB width
        translate([-1, wall + 2, body_h - pcb_h - 6])
            cube([wall + 2, 9, 4]);

        // 4. Screw terminal hole in LEFT wall
        //    KF301: ~15mm wide, ~14mm tall
        //    Position: upper area, beside USB-C
        translate([-1, wall + 12, body_h - pcb_h - comp_h - 0.5])
            cube([wall + 2, 15, comp_h + 0.5]);

        // 5. Screw holes through bottom of body into bosses
        //    4 corners, inset from edge
        translate([wall + 5, wall + 5, -1])
            cylinder(h = body_h + 2, r = boss_hole, $fn = 32);
        translate([shell_l - wall - 5, wall + 5, -1])
            cylinder(h = body_h + 2, r = boss_hole, $fn = 32);
        translate([wall + 5, shell_w - wall - 5, -1])
            cylinder(h = body_h + 2, r = boss_hole, $fn = 32);
        translate([shell_l - wall - 5, shell_w - wall - 5, -1])
            cylinder(h = body_h + 2, r = boss_hole, $fn = 32);
    }

    // 6. PCB ledges — two rails inside cavity
    //    PCB rests on these, sitting above the battery wire area
    translate([wall, wall, 0])
        cube([cav_l, ledge_t, ledge_h]);
    translate([wall, wall + pcb_w + clear - ledge_t, 0])
        cube([cav_l, ledge_t, ledge_h]);

    // 7. Screw bosses — solid cylinders inside cavity
    //    Holes were cut through them in step 5
    translate([wall + 5, wall + 5, 0])
        cylinder(h = boss_h, r = boss_r, $fn = 32);
    translate([shell_l - wall - 5, wall + 5, 0])
        cylinder(h = boss_h, r = boss_r, $fn = 32);
    translate([wall + 5, shell_w - wall - 5, 0])
        cylinder(h = boss_h, r = boss_r, $fn = 32);
    translate([shell_l - wall - 5, shell_w - wall - 5, 0])
        cylinder(h = boss_h, r = boss_r, $fn = 32);
}

// ── REMOVABLE LID ─────────────────────────────────────
// Solid box, subtract cavity from TOP (open top)
// Battery sits inside cavity
// Slides onto bottom of main body
module lid() {
    difference() {

        // 1. Solid outer shell — same L and W as body
        cube([shell_l, shell_w, lid_h]);

        // 2. Subtract battery cavity — enters from TOP (z=lid_h)
        //    Cavity goes from z=wall up to z=lid_h (top is open)
        translate([wall, wall, wall])
            cube([cav_l, cav_w, lid_cav_h + 1]);

        // 3. Screw clearance holes — line up with body bosses
        translate([wall + 5, wall + 5, -1])
            cylinder(h = wall + 3, r = boss_hole + 0.3, $fn = 32);
        translate([shell_l - wall - 5, wall + 5, -1])
            cylinder(h = wall + 3, r = boss_hole + 0.3, $fn = 32);
        translate([wall + 5, shell_w - wall - 5, -1])
            cylinder(h = wall + 3, r = boss_hole + 0.3, $fn = 32);
        translate([shell_l - wall - 5, shell_w - wall - 5, -1])
            cylinder(h = wall + 3, r = boss_hole + 0.3, $fn = 32);

        // 4. "OPEN ↑" label on outside of lid bottom face
        translate([shell_l / 2, shell_w / 2, -0.1])
            linear_extrude(height = 0.6)
                text("OPEN ↑", size = 5,
                     font = "Liberation Sans:style=Bold",
                     halign = "center", valign = "center");
    }

    // 5. Battery retaining walls — short ribs to locate battery
    translate([wall + 2, wall, wall])
        cube([2, bat_w, 2]);
    translate([wall + bat_l + 2, wall, wall])
        cube([2, bat_w, 2]);
}

// ── RENDER ────────────────────────────────────────────
if (part == "body") {
    main_body();
} else if (part == "lid") {
    lid();
} else {
    // Body — open face DOWN as printed (no supports needed on top)
    main_body();

    // Lid — shown separated, open face UP as printed
    // Offset to the right for preview
    translate([shell_l + 10, 0, 0])
        lid();
}
