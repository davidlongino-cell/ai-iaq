// Pocket probe enclosure — requirements-driven geometry
// Output selector:
//   "assembly"  -> body + lid separated for preview
//   "body"      -> body only
//   "lid"       -> lid only
//   "body-cavity-cut" | "body-usbc-cut" | "body-terminal-cut" | "body-boss-holes-cut"
//   "lid-cavity-cut"  | "lid-screw-holes-cut" | "lid-open-text-cut"
part = "assembly";

// ── INPUT DIMENSIONS ──────────────────────────────────
wall     = 2.0;
clear    = 0.5;
pcb_l    = 72.3;
pcb_w    = 17.8;
pcb_h    = 1.6;
comp_h   = 14.5;
bat_l    = 52.6;
bat_w    = 17.7;
bat_h    = 14.5;
jst_w    = 12.0;

// Connector cutouts (left end, x = 0 face)
usb_w    = 10.0;
usb_h    = 4.0;
term_w   = 16.0;
term_h   = 15.0;

// Mechanical features
ledge_t         = 2.0;
ledge_h         = 2.0;
boss_r          = 3.0;
boss_hole_r     = 1.25; // 2.5 mm diameter
lid_hole_r      = 1.5;
lip_h           = 3.0;
lip_t           = 1.2;
slide_clear     = 0.35;
battery_rib_w   = 2.0;
battery_rib_h   = 2.0;
wire_guide_w    = 1.0;
fuse_eps        = 0.2; // overlap to avoid coincident-face non-manifold splits

// ── DERIVED VALUES ────────────────────────────────────
pcb_lane_w = pcb_w + clear * 2;
cav_l      = pcb_l + clear * 2;
cav_w      = pcb_lane_w + jst_w;
shell_l    = cav_l + wall * 2;
shell_w    = cav_w + wall * 2;

body_cav_h = pcb_h + comp_h + clear; // open from bottom
body_h     = body_cav_h + wall;      // closed top
lid_cav_h  = bat_h + clear;          // open from top
lid_h      = lid_cav_h + wall;       // closed bottom

boss_x_inset = wall + 5;
boss_y_inset = wall + 5.4;
boss_h       = body_cav_h;

usb_y = wall + (pcb_lane_w - usb_w) / 2;
usb_z = wall + 2.0;
term_y = wall + (pcb_lane_w - term_w) / 2;
term_z = body_h - wall - term_h - 0.2;

// Battery region is centered in PCB lane; JST space stays on +Y side.
bat_y0 = wall + (pcb_lane_w - bat_w) / 2;
bat_x0 = wall + (cav_l - bat_l) / 2;

echo("Shell L", shell_l);
echo("Shell W", shell_w);
echo("Body H", body_h);
echo("Lid H", lid_h);
echo("Total H", body_h + lid_h);

module body_cavity_cut() {
    translate([wall, wall, -0.01])
        cube([cav_l, cav_w, body_cav_h + 0.02]);
}

module body_usbc_cut() {
    translate([-0.5, usb_y, usb_z])
        cube([wall + 1.0, usb_w, usb_h]);
}

module body_terminal_cut() {
    translate([-0.5, term_y, term_z])
        cube([wall + 1.0, term_w, term_h]);
}

module body_boss_holes_cut() {
    translate([boss_x_inset, boss_y_inset, -0.5])
        cylinder(h = boss_h + 1.0, r = boss_hole_r, $fn = 40);
    translate([shell_l - boss_x_inset, boss_y_inset, -0.5])
        cylinder(h = boss_h + 1.0, r = boss_hole_r, $fn = 40);
    translate([boss_x_inset, shell_w - boss_y_inset, -0.5])
        cylinder(h = boss_h + 1.0, r = boss_hole_r, $fn = 40);
    translate([shell_l - boss_x_inset, shell_w - boss_y_inset, -0.5])
        cylinder(h = boss_h + 1.0, r = boss_hole_r, $fn = 40);
}

module lid_cavity_cut() {
    translate([wall, wall, wall])
        cube([cav_l, cav_w, lid_h - wall + 0.01]);
}

module lid_screw_holes_cut() {
    translate([boss_x_inset, boss_y_inset, -0.5])
        cylinder(h = wall + 1.0, r = lid_hole_r, $fn = 40);
    translate([shell_l - boss_x_inset, boss_y_inset, -0.5])
        cylinder(h = wall + 1.0, r = lid_hole_r, $fn = 40);
    translate([boss_x_inset, shell_w - boss_y_inset, -0.5])
        cylinder(h = wall + 1.0, r = lid_hole_r, $fn = 40);
    translate([shell_l - boss_x_inset, shell_w - boss_y_inset, -0.5])
        cylinder(h = wall + 1.0, r = lid_hole_r, $fn = 40);
}

module lid_open_text_cut() {
    translate([shell_l / 2, shell_w / 2, -0.01])
        linear_extrude(height = 0.6)
            text("OPEN", size = 5.0, font = "Liberation Sans:style=Bold",
                 halign = "center", valign = "center");
}

module main_body() {
    union() {
        difference() {
            cube([shell_l, shell_w, body_h]);
            body_cavity_cut();      // keeps bottom open
            body_usbc_cut();        // left-end USB-C cutout
            body_terminal_cut();    // left-end screw terminal cutout
        }

        // PCB ledges, centered around PCB lane (wire space on +Y side)
        translate([wall - fuse_eps, wall, 0])
            cube([cav_l + 2 * fuse_eps, ledge_t, ledge_h]);
        translate([wall - fuse_eps, wall + pcb_lane_w - ledge_t, 0])
            cube([cav_l + 2 * fuse_eps, ledge_t, ledge_h]);

        // Corner bosses with blind M2.5 pilot holes
        difference() {
            union() {
                translate([boss_x_inset, boss_y_inset, 0])
                    cylinder(h = boss_h + fuse_eps, r = boss_r, $fn = 40);
                translate([shell_l - boss_x_inset, boss_y_inset, 0])
                    cylinder(h = boss_h + fuse_eps, r = boss_r, $fn = 40);
                translate([boss_x_inset, shell_w - boss_y_inset, 0])
                    cylinder(h = boss_h + fuse_eps, r = boss_r, $fn = 40);
                translate([shell_l - boss_x_inset, shell_w - boss_y_inset, 0])
                    cylinder(h = boss_h + fuse_eps, r = boss_r, $fn = 40);
            }
            body_boss_holes_cut();
        }
    }
}

module lid() {
    union() {
        difference() {
            // Base cup (closed bottom, open top)
            cube([shell_l, shell_w, lid_h]);
            lid_cavity_cut();
            lid_screw_holes_cut();
            lid_open_text_cut();
        }

        // Battery retaining ribs
        translate([bat_x0, bat_y0, wall - fuse_eps])
            cube([battery_rib_w, bat_w, battery_rib_h + fuse_eps]);
        translate([bat_x0 + bat_l - battery_rib_w, bat_y0, wall - fuse_eps])
            cube([battery_rib_w, bat_w, battery_rib_h + fuse_eps]);

        // JST wire guide rib along full length
        translate([wall, wall + pcb_lane_w, wall - fuse_eps])
            cube([cav_l, wire_guide_w, battery_rib_h + fuse_eps]);

        // Outside sliding lip/skirt: robust difference of two boxes.
        difference() {
            translate([-slide_clear - lip_t, -slide_clear - lip_t, lid_h - fuse_eps])
                cube([shell_l + 2 * (slide_clear + lip_t),
                      shell_w + 2 * (slide_clear + lip_t),
                      lip_h + fuse_eps]);
            translate([-slide_clear, -slide_clear, lid_h - fuse_eps - 0.01])
                cube([shell_l + 2 * slide_clear,
                      shell_w + 2 * slide_clear,
                      lip_h + fuse_eps + 0.02]);
        }
    }
}

// ── VIEW / DEBUG OUTPUT ───────────────────────────────
if (part == "body") {
    main_body();
} else if (part == "lid") {
    lid();
} else if (part == "body-cavity-cut") {
    body_cavity_cut();
} else if (part == "body-usbc-cut") {
    body_usbc_cut();
} else if (part == "body-terminal-cut") {
    body_terminal_cut();
} else if (part == "body-boss-holes-cut") {
    body_boss_holes_cut();
} else if (part == "lid-cavity-cut") {
    lid_cavity_cut();
} else if (part == "lid-screw-holes-cut") {
    lid_screw_holes_cut();
} else if (part == "lid-open-text-cut") {
    lid_open_text_cut();
} else {
    main_body();
    translate([shell_l + 12, 0, 0]) lid();
}
