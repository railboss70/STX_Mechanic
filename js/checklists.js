// Inspection checklists.
// Every unit gets the GENERAL section, then the sections for its kind of equipment.
// Edit the wording or add questions here. Each question needs a unique id (used to save answers).
// Answers are PASS / FAIL / N/A. Any FAIL opens the follow-up questions in app.js.

(function () {
  const S = {
    general: {
      title: "General walk-around",
      q: [
        ["gen_id", "EQ# / unit decals present and readable"],
        ["gen_damage", "No new body, frame or structural damage"],
        ["gen_welds", "No cracked welds or broken brackets"],
        ["gen_leaks", "No fluid leaks (oil, fuel, coolant, hydraulic)"],
        ["gen_safety_decals", "Safety and warning decals in place"],
        ["gen_clean", "Unit reasonably clean / no trash or loose items"],
      ],
    },
    engine: {
      title: "Engine & fluids",
      q: [
        ["eng_oil", "Engine oil level and condition"],
        ["eng_coolant", "Coolant level / no leaks at radiator or hoses"],
        ["eng_fuel", "Fuel and DEF level / caps in place"],
        ["eng_hyd", "Hydraulic oil level"],
        ["eng_belts", "Belts and hoses (cracks, wear, tension)"],
        ["eng_air", "Air filter / restriction indicator"],
        ["eng_battery", "Batteries, cables and terminals"],
        ["eng_codes", "No warning lights or active fault codes"],
        ["eng_exhaust", "Exhaust / aftertreatment (DPF, regen) OK"],
        ["eng_start", "Starts, idles and runs normally"],
      ],
    },
    cab: {
      title: "Cab & operator safety",
      q: [
        ["cab_belt", "Seat and seat belt"],
        ["cab_glass", "Windows, glass and mirrors"],
        ["cab_doors", "Doors, latches, hinges and door shocks"],
        ["cab_horn", "Horn and backup alarm"],
        ["cab_lights", "Work lights, beacons and strobes"],
        ["cab_wipers", "Wipers and washer"],
        ["cab_hvac", "Heat / A/C"],
        ["cab_gauges", "Gauges and controls work"],
        ["cab_steps", "Steps, grab handles and handrails"],
        ["cab_fire", "Fire extinguisher present and charged"],
      ],
    },
    truck: {
      title: "Truck / DOT",
      q: [
        ["trk_tires", "Tires: tread, pressure, cuts or bulges"],
        ["trk_wheels", "Wheels, lug nuts and hubs"],
        ["trk_brakes", "Service and parking brakes"],
        ["trk_air", "Air system: no leaks, builds pressure (if equipped)"],
        ["trk_steering", "Steering and front end"],
        ["trk_susp", "Suspension: springs, airbags, shocks"],
        ["trk_lights", "Head, tail, brake, turn and marker lights"],
        ["trk_hitch", "Hitch, pintle / 5th wheel and safety chains"],
        ["trk_dot", "DOT annual inspection current"],
        ["trk_papers", "Registration, insurance and permits in truck"],
        ["trk_triangles", "Reflective triangles and first aid kit"],
        ["trk_body", "Bed / body equipment (dump, crane, grapple, welder) works"],
      ],
    },
    hirail: {
      title: "Hi-rail gear (mark N/A if not equipped)",
      q: [
        ["hr_wheels", "Rail wheels: flange and tread wear"],
        ["hr_bearings", "Rail wheel bearings and seals"],
        ["hr_locks", "Rail gear locks, pins and stops"],
        ["hr_cyl", "Rail gear cylinders and hoses"],
        ["hr_brakes", "Rail gear brakes"],
        ["hr_align", "Gear alignment / tracks true on rail"],
        ["hr_sweeps", "Rail sweeps and guards"],
        ["hr_shunt", "Insulation / shunting OK"],
      ],
    },
    trailer: {
      title: "Trailer",
      q: [
        ["trl_tires", "Tires: tread, pressure, cuts or bulges"],
        ["trl_wheels", "Wheels, lug nuts and hubs / bearings"],
        ["trl_brakes", "Brakes and breakaway switch / battery"],
        ["trl_lights", "Lights and wiring plug"],
        ["trl_coupler", "Coupler, pintle eye, gooseneck or kingpin"],
        ["trl_chains", "Safety chains and hooks"],
        ["trl_jack", "Jack / landing gear"],
        ["trl_deck", "Deck boards / floor"],
        ["trl_ramps", "Ramps and ramp pins"],
        ["trl_tiedowns", "D-rings, stake pockets and tie-downs"],
        ["trl_doors", "Doors, hinges, latches and seals (enclosed)"],
        ["trl_frame", "Frame, crossmembers and suspension"],
        ["trl_plate", "Plate, registration and DOT inspection current"],
      ],
    },
    excavator: {
      title: "Excavator",
      q: [
        ["ex_tracks", "Tracks and track tension"],
        ["ex_under", "Undercarriage: rollers, idlers, sprockets"],
        ["ex_swing", "Swing bearing, swing motor and swing brake"],
        ["ex_pins", "Boom, stick and bucket pins / bushings"],
        ["ex_cyl", "Cylinders: no leaks, rods not scored"],
        ["ex_hoses", "Hydraulic hoses and lines (rubbing, leaks)"],
        ["ex_coupler", "Quick coupler and safety pin"],
        ["ex_teeth", "Bucket teeth and cutting edge"],
        ["ex_aux", "Aux hydraulics / attachment plumbing"],
        ["ex_travel", "Travel motors and final drives"],
        ["ex_guards", "Cylinder guards and belly pans"],
        ["ex_grease", "All grease points serviced"],
      ],
    },
    backhoe: {
      title: "Backhoe",
      q: [
        ["bh_tires", "Tires and wheels"],
        ["bh_brakes", "Brakes and park brake"],
        ["bh_steer", "Steering"],
        ["bh_loader", "Loader arms, pins and bushings"],
        ["bh_hoe", "Boom, dipper and swing pins / bushings"],
        ["bh_cyl", "Cylinders: no leaks, rods not scored"],
        ["bh_hoses", "Hydraulic hoses and lines"],
        ["bh_outrig", "Outriggers and pads"],
        ["bh_coupler", "Quick coupler / bucket and forks"],
        ["bh_teeth", "Bucket teeth and cutting edges"],
        ["bh_trans", "Transmission / shuttle works in all ranges"],
        ["bh_grease", "All grease points serviced"],
      ],
    },
    loaderTrack: {
      title: "Track loader / skid steer",
      q: [
        ["lt_tracks", "Tracks and track tension"],
        ["lt_under", "Undercarriage: rollers, idlers, sprockets"],
        ["lt_arms", "Lift arms, pins and bushings"],
        ["lt_attach", "Quick attach plate and locking pins"],
        ["lt_cyl", "Cylinders: no leaks, rods not scored"],
        ["lt_hoses", "Hydraulic hoses and couplers"],
        ["lt_interlock", "Seat bar / safety interlocks work"],
        ["lt_door", "Cab door, glass and latch"],
        ["lt_grease", "All grease points serviced"],
      ],
    },
    loaderRubber: {
      title: "Wheel loader",
      q: [
        ["lr_tires", "Tires and wheels"],
        ["lr_brakes", "Service and park brakes"],
        ["lr_steer", "Steering and articulation joint"],
        ["lr_linkage", "Lift arms, linkage pins and bushings"],
        ["lr_coupler", "Quick coupler and locking pins"],
        ["lr_cyl", "Cylinders: no leaks, rods not scored"],
        ["lr_hoses", "Hydraulic hoses and lines"],
        ["lr_edge", "Bucket / cutting edge / forks"],
        ["lr_trans", "Transmission shifts in all ranges"],
        ["lr_grease", "All grease points serviced"],
      ],
    },
    handler: {
      title: "Telehandler / material handler",
      q: [
        ["mh_tires", "Tires and wheels"],
        ["mh_brakes", "Service and park brakes"],
        ["mh_steer", "Steering modes"],
        ["mh_boom", "Boom, wear pads and extension"],
        ["mh_forks", "Forks, carriage and locking pins"],
        ["mh_cyl", "Cylinders and hoses"],
        ["mh_chart", "Load chart present and readable"],
        ["mh_alarms", "Overload / tilt alarms work"],
        ["mh_grease", "All grease points serviced"],
      ],
    },
    utv: {
      title: "UTV / cart / bus",
      q: [
        ["utv_tires", "Tires and wheels"],
        ["utv_brakes", "Brakes and park brake"],
        ["utv_steer", "Steering"],
        ["utv_lights", "Lights, horn and backup alarm"],
        ["utv_belts", "Seat belts and seats"],
        ["utv_rops", "ROPS / cab frame / doors"],
        ["utv_bed", "Bed, tailgate and dump latch"],
      ],
    },
    compressor: {
      title: "Air compressor",
      q: [
        ["ac_hitch", "Hitch, safety chains and tongue jack"],
        ["ac_tires", "Tires, wheels and lights"],
        ["ac_oil", "Compressor oil level"],
        ["ac_filter", "Compressor air filter"],
        ["ac_separator", "Separator / blows down normally"],
        ["ac_safety", "Safety valve and pressure gauge"],
        ["ac_hoses", "Air hoses, fittings and whip checks"],
        ["ac_panels", "Panels, doors and latches"],
      ],
    },
    production: {
      title: "Production / surfacing machine",
      q: [
        ["pr_workheads", "Workheads, tools and wear parts"],
        ["pr_hyd", "Hydraulic pumps, valves and leaks"],
        ["pr_hoses", "Hoses and lines (rubbing, leaks)"],
        ["pr_controls", "Controls, wiring and electrical"],
        ["pr_computer", "Computer / buggies / lasers work (if equipped)"],
        ["pr_wheels", "Rail wheels and axles"],
        ["pr_brakes", "Brakes and brake chambers"],
        ["pr_propel", "Travel / propel in both directions"],
        ["pr_brooms", "Brooms, wings and plows (if equipped)"],
        ["pr_estop", "Emergency stops and horn"],
        ["pr_couplers", "Couplers, drawbar and tow points"],
        ["pr_grease", "All grease points serviced"],
      ],
    },
    tool: {
      title: "Tool / power unit",
      q: [
        ["tl_runs", "Starts and runs normally"],
        ["tl_fluids", "Engine oil, fuel and hydraulic oil levels"],
        ["tl_hoses", "Hydraulic hoses and quick couplers"],
        ["tl_cords", "Cords, plugs and cables"],
        ["tl_guards", "Guards and shields in place"],
        ["tl_wear", "Blades, bits, tips or wear parts"],
        ["tl_controls", "Triggers, handles and controls"],
        ["tl_case", "Storage case / mounting / transport"],
      ],
    },
    attachment: {
      title: "Attachment",
      q: [
        ["at_mount", "Mounting pins, ears and coupler"],
        ["at_wear", "Teeth, edges, tines or wear parts"],
        ["at_cracks", "No cracks or broken welds"],
        ["at_hoses", "Hoses and couplers (if hydraulic)"],
        ["at_moving", "Moving parts work (motor, rotation, clamp)"],
        ["at_grease", "Grease points serviced"],
      ],
    },
    structure: {
      title: "Job shack / storage",
      q: [
        ["st_roof", "Roof, walls and floor (no leaks)"],
        ["st_doors", "Doors, locks and steps"],
        ["st_elec", "Electrical, lights and HVAC (if equipped)"],
        ["st_fire", "Fire extinguisher and first aid"],
        ["st_skids", "Skids, hitch or tie-downs"],
      ],
    },
    rented: {
      title: "Rented / leased",
      q: [
        ["rn_agreement", "Rental / lease agreement on file"],
        ["rn_damage", "Damage documented (compared to delivery)"],
        ["rn_service", "Service interval due tracked with owner"],
      ],
    },
  };

  // EQ# letters (first 2) help decide the kind of unit inside mixed categories.
  // Numbers that don't end in "00" are usually attachments (EX0201 bucket for EX0200).
  // EX/LB/LR/LT numbers not ending in 00 (EX0201 bucket, LB0101 forks), or with 00 in the
  // middle (LT0001 roller, LR0000 attachment group), are attachments for that machine.
  function isAttachment(eq) {
    const id = String(eq.id || "").trim().toUpperCase();
    const m = /^([A-Z]{2})(\d{2})(\d{2})$/.exec(id);
    if (!m || !/^(EX|LB|LR|LT)$/.test(m[1])) return false;
    return m[3] !== "00" || m[2] === "00";
  }
  // Truck-mounted welders / compressors (FM0201, FM0302) are checked like tools.
  function isTruckTool(eq) {
    const m = /^FM\d{2}(\d{2})$/.exec(String(eq.id || "").trim().toUpperCase());
    return !!(m && m[1] !== "00");
  }

  function sectionsFor(eq) {
    const cat = String(eq.category || "").toLowerCase();
    const id = String(eq.id || "").trim().toUpperCase();
    const k = ["general"];
    const add = (...s) => s.forEach((x) => { if (!k.includes(x)) k.push(x); });

    if (cat.startsWith("rented")) {
      // Vehicles/equipment from outside companies: general + truck checks
      add("engine", "cab", "truck", "hirail", "rented");
    } else if (isTruckTool(eq)) {
      add("engine", "tool");
    } else if (cat === "attachment" || isAttachment(eq)) {
      add("attachment");
    } else if (cat.startsWith("trailer")) {
      add("trailer");
    } else if (cat === "fleet- jobsite") {
      add("engine", "utv");
    } else if (cat.startsWith("fleet")) {
      add("engine", "cab", "truck");
      if (/rail|grapple|mechanic|dump/.test(cat) || cat === "fleet") add("hirail");
    } else if (cat.startsWith("excavator")) {
      add("engine", "cab", "excavator", "hirail");
    } else if (cat.startsWith("backhoe")) {
      add("engine", "cab", "backhoe", "hirail");
    } else if (cat === "loader- track") {
      add("engine", "cab", "loaderTrack");
    } else if (cat === "loader- rubber") {
      add("engine", "cab", "loaderRubber", "hirail");
    } else if (cat.startsWith("material")) {
      add("engine", "cab", "handler");
    } else if (cat.startsWith("air comp")) {
      add("engine", "compressor");
    } else if (cat.startsWith("production")) {
      add("engine", "cab", "production");
    } else if (cat.startsWith("tools")) {
      if (/^OU/.test(id)) add("engine", "utv");
      else add("tool");
    } else if (cat.startsWith("project")) {
      if (/^OJ/.test(id)) add("structure");
      else if (/^OC/.test(id)) add("trailer", "tool");
    }
    return k.map((key) => ({ key, title: S[key].title, questions: S[key].q.map(([id, text]) => ({ id, text })) }));
  }

  // Follow-up choices used when a question FAILS
  const FOLLOW = {
    type: [
      { v: "R", label: "Repair", sub: "Broken / not working" },
      { v: "M", label: "Maintenance", sub: "Service / wear item" },
      { v: "U", label: "Upgrade", sub: "Add or improve" },
    ],
    severity: [
      { v: "redtag", label: "Red tag", sub: "Do not operate" },
      { v: "down", label: "Down", sub: "Fix before use" },
      { v: "caution", label: "Use with caution", sub: "Can run for now" },
      { v: "ok", label: "OK to run", sub: "Not urgent" },
    ],
    priority: [
      { v: 1, label: "1", sub: "Fix before it's used" },
      { v: 2, label: "2", sub: "Fix at downtime" },
      { v: 3, label: "3", sub: "When mechanic has time" },
    ],
    // Questions that build on the work type
    R: [
      { id: "cause", q: "What caused it?", opts: ["Normal wear", "Damage / accident", "Operator", "Unknown"] },
      { id: "parts", q: "Parts needed?", opts: ["Need to order", "On hand", "No parts needed", "Not sure yet"] },
    ],
    M: [
      { id: "service", q: "What kind of service?", opts: ["PM service", "Fluids", "Filters", "Tires / tracks", "Grease / lube", "Adjustment", "Other"] },
      { id: "due", q: "When is it due?", opts: ["Now / overdue", "This week", "Next downtime"] },
      { id: "parts", q: "Parts needed?", opts: ["Need to order", "On hand", "No parts needed", "Not sure yet"] },
    ],
    U: [
      { id: "reason", q: "Why the upgrade?", opts: ["Safety", "Productivity", "Job / customer requirement", "Other"] },
      { id: "approval", q: "Needs equipment manager approval?", opts: ["Yes", "No"] },
      { id: "parts", q: "Parts needed?", opts: ["Need to order", "On hand", "No parts needed", "Not sure yet"] },
    ],
    location: ["In-house", "Field Repair", "Outsourced"],
  };

  const SEVERITY_LABEL = { redtag: "RED TAG – Do not operate", down: "DOWN – Fix before use", caution: "Use with caution", ok: "OK to run" };
  const TYPE_LABEL = { R: "Repair", M: "Maintenance", U: "Upgrade" };

  window.STX_CHECK = { sectionsFor, FOLLOW, SEVERITY_LABEL, TYPE_LABEL, SECTIONS: S, isAttachment };
})();
