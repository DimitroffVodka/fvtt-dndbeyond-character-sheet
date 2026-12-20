const MODULE_ID = "dndbeyond-character-sheet";
const TEMPLATE_PATH = `modules/${MODULE_ID}/templates`;

/**
 * Build the sheet class. This runs during the `init` hook, because the dnd5e
 * system's sheet classes only exist once the system has loaded.
 * @returns {typeof dnd5e.applications.actor.CharacterActorSheet}
 */
function defineSheetClass() {
  const { CharacterActorSheet } = dnd5e.applications.actor;

  return class DNDBeyondCharacterSheet5e extends CharacterActorSheet {
    constructor(options={}) {
      // dnd5e remembers one window size for all character sheets. This sheet is much
      // wider than the system's, so it keeps its own remembered size instead.
      const { width, height } = game.user.getFlag(MODULE_ID, "sheetSize") ?? {};
      options.position ??= {};
      options.position.width ??= width ?? DNDBeyondCharacterSheet5e.DEFAULT_OPTIONS.position.width;
      options.position.height ??= height ?? DNDBeyondCharacterSheet5e.DEFAULT_OPTIONS.position.height;
      super(options);
    }

    /** @override */
    static DEFAULT_OPTIONS = {
      actions: {
        dndbcsCreateItem: DNDBeyondCharacterSheet5e.#createItem,
        dndbcsCycleProficiency: DNDBeyondCharacterSheet5e.#cycleProficiency,
        dndbcsEffect: DNDBeyondCharacterSheet5e.#onEffectControl,
        dndbcsFilter: DNDBeyondCharacterSheet5e.#toggleFilter,
        dndbcsActionFilter: DNDBeyondCharacterSheet5e.#setActionFilter,
        dndbcsActivity: DNDBeyondCharacterSheet5e.#onActivity,
        dndbcsOpenItem: DNDBeyondCharacterSheet5e.#openItem,
        dndbcsUsePip: DNDBeyondCharacterSheet5e.#onUsePip,
        dndbcsToggleContainer: DNDBeyondCharacterSheet5e.#toggleContainer
      },
      classes: ["dndbcs", "themed", "theme-light"],
      position: {
        width: 1220,
        height: 940
      }
    };

    /**
     * The whole sheet is rendered from one template, so the layout matches the
     * original single-page design (header on top, skills on the left, tabs on the right).
     * @override
     */
    static PARTS = {
      sheet: {
        template: `${TEMPLATE_PATH}/dndbeyond-character-sheet.hbs`,
        scrollable: [".dndbcs-tab-body"]
      }
    };

    /** @override */
    static TABS = [
      { tab: "actions", label: "DNDBCS.Tabs.Actions" },
      { tab: "inventory", label: "DND5E.Inventory" },
      { tab: "features", label: "DND5E.Features" },
      { tab: "spellbook", label: "TYPES.Item.spellPl" },
      { tab: "effects", label: "DND5E.EFFECT.Tab" },
      { tab: "biography", label: "DND5E.Biography" }
    ];

    /**
     * Drop the dnd5e system's own sheet styling (`dnd5e2`) and layout classes,
     * so only this module's stylesheet applies to the sheet.
     * @override
     */
    _initializeApplicationOptions(options) {
      options = super._initializeApplicationOptions(options);
      const remove = new Set(["dnd5e2", "vertical-tabs", "hidden-title", "standard-form"]);
      options.classes = options.classes.filter(c => !remove.has(c));
      return options;
    }

    /**
     * The original sheet had no play/edit toggle: every field could always be edited.
     * Keep that behaviour by always rendering in edit mode.
     * @override
     */
    _configureRenderOptions(options) {
      super._configureRenderOptions(options);
      this._mode = this.constructor.MODES.EDIT;
    }

    /**
     * Which filter buttons are switched on, per list (actions, inventory, features, spellbook).
     * @type {Record<string, Set<string>>}
     */
    _dndbcsFilters = {};

    /**
     * Search text typed into each list's search box.
     * @type {Record<string, string>}
     */
    _dndbcsSearch = {};

    /** @override */
    _renderModeToggle() {}

    /** @inheritDoc */
    async _onRender(context, options) {
      await super._onRender(context, options);
      for ( const input of this.element.querySelectorAll("input.dndbcs-search") ) {
        input.value = this._dndbcsSearch[input.dataset.list] ?? "";
        input.addEventListener("input", event => {
          this._dndbcsSearch[input.dataset.list] = event.currentTarget.value;
          this._applyDNDBFilters();
        });
        // Typing in the search box must not submit the sheet's form.
        input.addEventListener("change", event => event.stopPropagation());
      }
      this._applyDNDBFilters();
    }

    /**
     * The filter picked on the Actions tab (all, attack, action, bonus, reaction, other, limited).
     * @type {string}
     */
    _dndbcsActionFilter = "all";

    /**
     * Containers the user has folded shut on the Inventory tab. Containers start open.
     * @type {Set<string>}
     */
    _dndbcsClosedContainers = new Set();

    /**
     * Show or hide item rows to match the active filter buttons and search text.
     */
    _applyDNDBFilters() {
      // The Actions tab is filtered by CSS, using the data-filter attribute.
      const actions = this.element.querySelector(".dndbcs-actions");
      if ( actions ) {
        actions.dataset.filter = this._dndbcsActionFilter;
        for ( const button of actions.querySelectorAll(".dndb-filter[data-filter]") ) {
          button.classList.toggle("active", button.dataset.filter === this._dndbcsActionFilter);
        }
      }

      for ( const list of this.element.querySelectorAll(".dndbcs-list[data-list]") ) {
        const key = list.dataset.list;
        const filters = this._dndbcsFilters[key] ?? new Set();
        const search = (this._dndbcsSearch[key] ?? "").trim().toLowerCase();
        const activation = ["action", "bonus", "reaction"].filter(f => filters.has(f));

        for ( const button of list.querySelectorAll(".filter-item[data-filter]") ) {
          button.classList.toggle("active", filters.has(button.dataset.filter));
        }

        for ( const row of list.querySelectorAll("li.item[data-item-id]") ) {
          const types = (row.dataset.activation ?? "").split(" ");
          let visible = !activation.length || activation.some(t => types.includes(t));
          if ( filters.has("concentration") ) visible &&= row.dataset.concentration === "true";
          if ( filters.has("ritual") ) visible &&= row.dataset.ritual === "true";
          if ( filters.has("prepared") ) visible &&= row.dataset.prepared === "true";
          if ( search ) visible &&= row.querySelector(".item-name h4")?.textContent.toLowerCase().includes(search);
          row.classList.toggle("filtered", !visible);
        }
      }
    }

    /**
     * Save this sheet's window size under the module's own flag (see constructor).
     * @override
     */
    _onPosition(position) {
      this._dndbcsSaveSize ??= foundry.utils.debounce(({ width, height }) => {
        if ( !Number.isFinite(width) || !Number.isFinite(height) ) return;
        game.user.setFlag(MODULE_ID, "sheetSize", { width, height });
      }, 250);
      this._dndbcsSaveSize(position);
    }

    /**
     * dnd5e injects attunement and spell slot controls into its own templates.
     * This sheet draws those itself, so skip the injection.
     * @override
     */
    _renderAttunement(context, options) {}

    /** @override */
    _renderSpellbook(context, options) {}

    /** @override */
    async _preparePartContext(partId, context, options) {
      context = await super._preparePartContext(partId, context, options);
      if ( partId !== "sheet" ) return context;

      // Reuse the dnd5e system's own data preparation for each area of the sheet.
      await this._prepareHeaderContext(context, options);
      await this._prepareSidebarContext(context, options);
      await this._prepareDetailsContext(context, options);

      context.dndbcs = this._prepareDNDBContext(context);
      context.dndbcs.lists = await this._prepareDNDBLists(context);
      context.dndbcs.actions = await this._prepareDNDBActions();
      context.dndbcs.effects = this._prepareDNDBEffects();
      await this._prepareBiographyContext(context, options);
      return context;
    }

    /**
     * Extra values used only by this sheet's template.
     * @param {object} context  The render context prepared by dnd5e.
     * @returns {object}
     */
    _prepareDNDBContext(context) {
      const system = this.actor.system;
      const { attributes, details } = system;

      // Ability scores, in the order the system defines them.
      const abilities = this._prepareAbilities(context);

      // Primary/secondary/tertiary resources.
      const resources = ["primary", "secondary", "tertiary"].map(key => ({
        key,
        ...(system.resources?.[key] ?? {}),
        placeholder: game.i18n.localize(`DND5E.Resource${key.titleCase()}`)
      }));

      // Species & background can be items (2024 rules) or plain text (older characters).
      const nameOf = value => (value instanceof Item) ? value.name : (value ?? "");

      return {
        abilities,
        resources,
        species: nameOf(details.race),
        background: nameOf(details.background),
        classLabel: context.labels.class,
        hitDice: { value: attributes.hd?.value ?? 0, max: attributes.hd?.max ?? 0 },
        speed: context.speed,
        restTypes: CONFIG.DND5E.restTypes,
        currency: Object.entries(CONFIG.DND5E.currencies).map(([key, config]) => ({
          key, label: config.label, value: system.currency?.[key] ?? 0
        })),
        encumbrance: attributes.encumbrance,
        weightUnit: CONFIG.DND5E.weightUnits?.[attributes.encumbrance?.units]?.abbreviation
          ?? game.i18n.localize("DND5E.AbbreviationLbs"),
        spellcastingAbilities: Object.fromEntries(
          Object.entries(CONFIG.DND5E.abilities).map(([key, config]) => [key, config.label])
        )
      };
    }

    /**
     * Build the item lists shown on the Actions, Inventory, Features and Spells tabs.
     * @param {object} context  The render context prepared by dnd5e.
     * @returns {Promise<object>}
     */
    async _prepareDNDBLists(context) {
      const COMBAT = ["action", "bonus", "reaction"];
      const items = this.actor.items.filter(i => this._isItemVisible(i));
      const rows = new Map();
      for ( const item of items ) rows.set(item.id, await this._prepareDNDBRow(item, context));
      const rowsFor = list => list.map(i => rows.get(i.id)).filter(r => r);
      const isCombat = row => row.activationTypes.some(t => COMBAT.includes(t));
      const sortByName = (a, b) => a.name.localeCompare(b.name, game.i18n.lang);

      // Physical items that sit at the top level (not inside a container).
      const physical = items.filter(i => i.system.isPhysical && !this.actor.items.has(i.system.container));
      // Each container row lists the items inside it (and inside any containers within it).
      const addContents = (row, depth=0) => {
        row.isContainer = true;
        row.isOpen = !this._dndbcsClosedContainers.has(row.id);
        row.contents = rowsFor(items.filter(i => i.system.container === row.id)).sort((a, b) => a.item.sort - b.item.sort);
        row.capacity = row.item.system.capacity?.weight?.value || null;
        for ( const child of row.contents ) {
          child.depth = depth + 1;
          if ( child.item.type === "container" ) addContents(child, depth + 1);
        }
      };
      for ( const item of items.filter(i => i.type === "container") ) {
        const row = rows.get(item.id);
        if ( row && !row.contents ) addContents(row, row.depth ?? 0);
      }
      const inventoryTypes = ["weapon", "equipment", "consumable", "tool", "container", "loot"];
      const inventory = inventoryTypes.map(type => ({
        type,
        label: `TYPES.Item.${type}Pl`,
        rows: rowsFor(physical.filter(i => i.type === type)).sort((a, b) => a.item.sort - b.item.sort)
      })).filter(s => s.rows.length || ["weapon", "equipment", "consumable", "loot"].includes(s.type));

      // Features: classes first, then active and passive features.
      const classes = rowsFor(items.filter(i => i.type === "class"))
        .sort((a, b) => b.item.system.levels - a.item.system.levels);
      for ( const row of classes ) {
        const subclass = row.item.subclass;
        row.subclass = subclass?.name ?? "";
        row.level = row.item.system.levels;
      }
      const origins = rowsFor(items.filter(i => ["race", "background", "subclass"].includes(i.type))).sort(sortByName);
      const feats = rowsFor(items.filter(i => i.type === "feat")).sort((a, b) => a.item.sort - b.item.sort);
      const features = [
        { id: "classes", label: "TYPES.Item.classPl", isClass: true, rows: classes },
        { id: "active", label: "DND5E.FeatureActive", hasActions: true, rows: feats.filter(r => r.activationTypes.length) },
        { id: "passive", label: "DND5E.FeaturePassive", rows: feats.filter(r => !r.activationTypes.length) },
        { id: "origin", label: "DNDBCS.Origin", rows: origins }
      ].filter(s => s.rows.length || ["active", "passive"].includes(s.id));

      // Spellbook, using dnd5e's own sections (levels, pact magic, innate...).
      const spellbook = Object.values(context.spellbook ?? {}).sort((a, b) => {
        return (a.order - b.order) || ((a.dataset.level ?? 0) - (b.dataset.level ?? 0));
      }).map(section => {
        const slots = section.usesSlots ? foundry.utils.getProperty(this.actor.system.spells, section.slot) : null;
        return {
          label: section.label,
          slot: section.slot,
          usesSlots: section.usesSlots,
          slots: slots ? { value: slots.value ?? 0, max: slots.max ?? 0 } : null,
          dataset: section.dataset,
          canPrepare: section.items.some(i => rows.get(i.id)?.preparation?.applicable),
          rows: rowsFor(section.items)
        };
      });

      return { inventory, features, spellbook };
    }

    /**
     * Build the Actions tab, laid out like D&D Beyond's: one section each for
     * Actions, Bonus Actions, Reactions and Other. Each section has a table of
     * attacks (anything with a to-hit, a save DC or damage), the basic actions
     * everyone can take, and the descriptions of features used that way.
     * @returns {Promise<object>}
     */
    async _prepareDNDBActions() {
      const SECTIONS = ["action", "bonus", "reaction", "other"];
      const sections = Object.fromEntries(SECTIONS.map(id => [id, { id, attacks: [], features: [] }]));
      const sectionOf = type => SECTIONS.includes(type) ? type : "other";

      // Only things the character can use right now: equipped gear (natural weapons are
      // always ready), features, and spells they can cast.
      const isReady = item => {
        if ( item.type === "spell" ) {
          const prepares = CONFIG.DND5E.spellcasting[item.system.method]?.prepares;
          return (item.system.level === 0) || !prepares || (item.system.prepared > 0);
        }
        if ( item.type === "feat" ) return true;
        if ( !item.system.isPhysical ) return false;
        return !("equipped" in item.system) || item.system.equipped || (item.system.type?.value === "natural");
      };

      const items = this.actor.items.filter(i => this._isItemVisible(i) && isReady(i))
        .sort((a, b) => (a.sort - b.sort) || a.name.localeCompare(b.name, game.i18n.lang));

      for ( const item of items ) {
        // Enchantments set things up rather than being used in a fight, so they're left out.
        const activities = (item.system.activities?.filter(a => !a.isHidden && (a.type !== "enchant")) ?? []);
        if ( !activities.length ) continue;

        let featureSection = null;
        for ( const activity of activities ) {
          const section = sectionOf(activity.activation?.type);
          const row = this._prepareDNDBAttackRow(item, activity, activities.length);
          if ( row ) sections[section].attacks.push(row);
          // Remember the first (most important) section this item is used in.
          if ( !featureSection || (SECTIONS.indexOf(section) < SECTIONS.indexOf(featureSection)) ) {
            featureSection = section;
          }
        }

        // Features (and gear with no attack) also get their description written out.
        const hasAttack = activities.some(a => this._prepareDNDBAttackRow(item, a, 1));
        if ( (item.type === "feat") || (item.system.isPhysical && !hasAttack) ) {
          sections[featureSection].features.push(await this._prepareDNDBFeature(item));
        }
      }

      // Weapons first, then spells, then features, like D&D Beyond.
      const typeOrder = { weapon: 0, spell: 1, feat: 2 };
      for ( const section of Object.values(sections) ) {
        section.attacks.sort((a, b) => (typeOrder[a.type] ?? 3) - (typeOrder[b.type] ?? 3));
      }

      // The actions anyone can take in combat, as links to the rules.
      const combat = {
        action: ["attack", "dash", "disengage", "dodge", "grapple", "help", "hide", "Improvise", "influence",
          "magic", "ready", "search", "shove", "study", "utilize"],
        bonus: ["twoweaponfighting"],
        reaction: ["opportunityattacks"],
        other: ["useanobject"]
      };
      const labels = { grapple: "Grapple", shove: "Shove", twoweaponfighting: "Two-Weapon Fighting",
        opportunityattacks: "Opportunity Attack", useanobject: "Interact with an Object" };
      const TextEditor = foundry.applications.ux.TextEditor.implementation;
      for ( const id of SECTIONS ) {
        const parts = combat[id].map(key => {
          if ( !(key in CONFIG.DND5E.rules) ) return key;
          return labels[key] ? `&Reference[${key}]{${labels[key]}}` : `&Reference[${key}]`;
        });
        sections[id].combat = await TextEditor.enrichHTML(parts.join(", "));
        sections[id].label = `DNDBCS.ActionSection.${id}`;
        sections[id].hasLimited = sections[id].attacks.some(r => r.limited) || sections[id].features.some(f => f.limited);
        sections[id].hasLimitedAttacks = sections[id].attacks.some(r => r.limited);
      }

      // Characters with Extra Attack get more than one attack per Attack action.
      const extra = { "extra attack": 2, "two extra attacks": 3, "three extra attacks": 4 };
      const attacksPerAction = Math.max(1, ...this.actor.items.map(i => extra[i.name.toLowerCase()] ?? 1));

      return { sections: SECTIONS.map(id => sections[id]), attacksPerAction };
    }

    /**
     * Prepare one row of an Actions tab attack table, or return null if the activity
     * has no to-hit, save or damage to show.
     * @param {Item5e} item
     * @param {Activity} activity
     * @param {number} count  How many activities the item has.
     * @returns {object|null}
     */
    _prepareDNDBAttackRow(item, activity, count) {
      const labels = activity.labels ?? {};
      const damage = (labels.damage ?? labels.damages ?? []).find(d => d.formula);
      const isAttack = activity.type === "attack";
      const isSave = activity.type === "save";
      if ( !isAttack && !isSave && !damage ) return null;

      // Hit / DC column.
      let hit = null;
      if ( isAttack ) hit = { type: "attack", value: labels.toHit ?? "" };
      else if ( isSave ) {
        const abilities = Array.from(activity.save?.ability ?? []);
        hit = {
          type: "save",
          dc: activity.save?.dc?.value ?? "",
          ability: abilities.map(a => CONFIG.DND5E.abilities[a]?.abbreviation ?? a).join("/").toUpperCase()
        };
      }

      // Damage column, with the damage type's icon.
      const damageType = damage?.damageType;
      const typeConfig = CONFIG.DND5E.damageTypes[damageType] ?? CONFIG.DND5E.healingTypes[damageType];

      // Range column: "20 (60)" for thrown or ranged weapons, "5 ft. Reach" for melee.
      const isMelee = (activity.attack?.type?.value === "melee")
        || ((activity.type !== "attack") && (item.type === "weapon")
          && ["simpleM", "martialM", "natural", "improv"].includes(item.system.type?.value));
      const source = item.type === "weapon" ? item.system.range : activity.range;
      let range;
      if ( Number(source?.value) && (source.units === "ft" || source.units === "m") ) {
        const long = Number(source.long) || null;
        range = { value: source.value, long, units: `${source.units}.`, note: (isMelee && !long) ? "Reach" : "" };
        if ( isMelee && !long && source.reach ) range.value = source.reach;
      } else if ( source?.units && !["", "none"].includes(source.units) ) {
        range = { text: labels.range ?? CONFIG.DND5E.rangeTypes?.[source.units] ?? source.units };
      }

      // Name and the small grey line underneath it.
      const defaultName = game.i18n.localize(activity.constructor.metadata?.title ?? "");
      const namedActivity = (count > 1) && activity.name && (activity.name !== defaultName) && (activity.name !== item.name);
      let name = item.name;
      const subtitle = [];
      if ( item.type === "weapon" ) {
        subtitle.push(game.i18n.localize(isMelee ? "DNDBCS.MeleeWeapon" : "DNDBCS.RangedWeapon"));
      } else if ( item.type === "spell" ) {
        subtitle.push(item.labels.level ?? "");
      } else if ( item.type === "feat" ) {
        subtitle.push(CONFIG.DND5E.featureTypes[item.system.type?.value]?.label ?? "");
      }
      if ( namedActivity ) {
        if ( item.type === "feat" ) {
          name = activity.name;
          subtitle.splice(0, 1, item.name);
        } else subtitle.push(activity.name);
      }

      // Notes column: weapon properties, spell components, or uses left.
      const notes = [];
      if ( item.type === "weapon" ) {
        for ( const p of item.system.properties ?? [] ) {
          const label = CONFIG.DND5E.itemProperties[p]?.label;
          if ( label && (p !== "mgc") ) notes.push(game.i18n.localize(label));
        }
        const mastery = CONFIG.DND5E.weaponMasteries?.[item.system.mastery]?.label;
        if ( mastery ) notes.push(game.i18n.localize(mastery));
        if ( Number(item.system.range?.long) ) notes.push(`Range (${item.system.range.value}/${item.system.range.long})`);
      } else if ( item.type === "spell" ) {
        if ( item.system.properties?.has("concentration") ) notes.push(game.i18n.localize("DND5E.Concentration"));
        if ( item.labels.components?.vsm ) notes.push(item.labels.components.vsm.replace(/,\s*/g, "/"));
      }
      const limited = this._dndbcsUsesNote(item, activity);
      if ( limited ) notes.push(limited);

      return {
        itemId: item.id,
        activityId: activity.id,
        name,
        subtitle: subtitle.filter(s => s).join(" • "),
        img: item.img,
        type: item.type,
        isSpell: item.type === "spell",
        range,
        hit,
        damage: damage ? {
          formula: damage.formula.replace(/\s+/g, ""),
          icon: typeConfig?.icon ?? "",
          label: typeConfig?.label ?? ""
        } : null,
        notes: notes.join(", "),
        limited: !!limited
      };
    }

    /**
     * A short "uses left" note, like "2/2 LR", when the activity spends limited uses.
     * @param {Item5e} item
     * @param {Activity} activity
     * @returns {string}
     */
    _dndbcsUsesNote(item, activity) {
      const own = activity.uses;
      if ( own?.max ) {
        const period = CONFIG.DND5E.limitedUsePeriods[own.recovery?.[0]?.period]?.abbreviation ?? "";
        return `${own.value}/${own.max} ${period}`.trim();
      }
      const spendsItemUses = activity.consumption?.targets?.some(t => (t.type === "itemUses") && !t.target);
      const uses = item.system.uses;
      if ( spendsItemUses && uses?.max ) {
        const period = CONFIG.DND5E.limitedUsePeriods[uses.recovery?.[0]?.period]?.abbreviation ?? "";
        return `${uses.value}/${uses.max} ${period}`.trim();
      }
      return "";
    }

    /**
     * Prepare a feature's description block for the Actions tab, with its limited uses.
     * @param {Item5e} item
     * @returns {Promise<object>}
     */
    async _prepareDNDBFeature(item) {
      const description = item.system.description?.chat || item.system.description?.value || "";
      const enriched = await foundry.applications.ux.TextEditor.implementation.enrichHTML(description, {
        rollData: item.getRollData(), relativeTo: item, secrets: item.isOwner
      });
      const uses = item.system.uses;
      const max = Number(uses?.max) || 0;
      let usesData = null;
      if ( max ) {
        const spent = max - (uses.value ?? 0);
        const period = uses.recovery?.[0]?.period;
        usesData = {
          value: uses.value,
          max,
          // Up to 10 uses are shown as boxes to tick, like D&D Beyond. More than that uses a number box.
          pips: max <= 10 ? Array.fromRange(max).map(i => ({ index: i, spent: i < spent })) : null,
          recovery: game.i18n.localize(CONFIG.DND5E.limitedUsePeriods[period]?.label ?? "")
        };
      }
      return {
        itemId: item.id,
        name: item.name,
        subtitle: item.type === "feat" ? "" : game.i18n.localize(CONFIG.Item.typeLabels[item.type]),
        description: enriched,
        uses: usesData,
        limited: !!max
      };
    }

    /**
     * Prepare one item row.
     * @param {Item5e} item
     * @param {object} context
     * @returns {Promise<object>}
     */
    async _prepareDNDBRow(item, context) {
      const ctx = context.itemContext[item.id] ?? {};
      const system = item.system;
      const activities = system.activities?.filter(a => !a.isHidden) ?? [];
      const activationTypes = new Set(activities.map(a => a.activation?.type).filter(t => t));
      if ( (item.type === "spell") && system.activation?.type ) activationTypes.add(system.activation.type);
      const firstActivity = ctx.activities?.[0];

      // A spell is ready to cast if it's a cantrip, prepared, or doesn't need preparing.
      let isCastable = false;
      if ( item.type === "spell" ) {
        const prepares = CONFIG.DND5E.spellcasting[system.method]?.prepares;
        isCastable = (system.level === 0) || !prepares || (system.prepared > 0);
      }

      const row = {
        item,
        id: item.id,
        uuid: item.uuid,
        name: item.name,
        img: item.img,
        quantity: system.quantity,
        isStack: (system.quantity ?? 1) > 1,
        // dnd5e only prepares weights for top-level items, so work it out for items inside containers.
        weight: ctx.totalWeight ?? (system.weight?.value
          ? Math.round(system.weight.value * (system.quantity ?? 1) * 100) / 100 : undefined),
        canEquip: "equipped" in system,
        equipped: system.equipped,
        attunement: system.attunement ? (system.attuned ? "attuned" : "required") : null,
        uses: ctx.uses ?? {},
        activation: (item.type === "spell") ? (ctx.activation ?? "") : (firstActivity?.activation ?? ""),
        activationTypes: Array.from(activationTypes),
        filterTypes: Array.from(activationTypes).join(" "),
        concentration: system.properties?.has?.("concentration") ?? false,
        ritual: system.properties?.has?.("ritual") ?? false,
        preparation: ctx.preparation,
        isCastable,
        labels: item.labels,
        isExpanded: !!ctx.isExpanded,
        summary: ""
      };
      if ( row.isExpanded && ctx.expanded ) {
        row.summary = await foundry.applications.handlebars.renderTemplate(
          "systems/dnd5e/templates/items/parts/item-summary.hbs", ctx.expanded
        );
      }
      return row;
    }

    /**
     * Prepare active effects, grouped the same way as dnd5e's own sheet.
     * @returns {object[]}
     */
    _prepareDNDBEffects() {
      const categories = dnd5e.applications.components.EffectsElement.prepareCategories(
        this.actor.allApplicableEffects()
      );
      return Object.values(categories).filter(c => !c.isEnchantment && !c.hidden).map(c => ({
        ...c,
        effects: c.effects.map(effect => ({
          id: effect.id,
          parentId: (effect.parent === this.actor) ? "" : effect.parent.id,
          name: effect.name,
          img: effect.img,
          source: effect.sourceName,
          duration: effect.duration?.label ?? "",
          disabled: effect.disabled
        }))
      }));
    }

    /**
     * Switch a filter button on or off.
     * @this {DNDBeyondCharacterSheet5e}
     * @param {PointerEvent} event
     * @param {HTMLElement} target
     */
    static #toggleFilter(event, target) {
      const list = target.closest(".dndbcs-list")?.dataset.list;
      if ( !list ) return;
      const filters = this._dndbcsFilters[list] ??= new Set();
      const filter = target.dataset.filter;
      if ( filters.has(filter) ) filters.delete(filter);
      else filters.add(filter);
      this._applyDNDBFilters();
    }

    /**
     * Open or fold shut a container's contents on the Inventory tab.
     * @this {DNDBeyondCharacterSheet5e}
     * @param {PointerEvent} event
     * @param {HTMLElement} target
     */
    static #toggleContainer(event, target) {
      const id = target.closest("[data-item-id]")?.dataset.itemId;
      if ( !id ) return;
      if ( this._dndbcsClosedContainers.has(id) ) this._dndbcsClosedContainers.delete(id);
      else this._dndbcsClosedContainers.add(id);
      return this.render();
    }

    /**
     * Pick a filter on the Actions tab. Only one filter is on at a time, like D&D Beyond.
     * @this {DNDBeyondCharacterSheet5e}
     * @param {PointerEvent} event
     * @param {HTMLElement} target
     */
    static #setActionFilter(event, target) {
      this._dndbcsActionFilter = target.dataset.filter ?? "all";
      this._applyDNDBFilters();
    }

    /**
     * Use an activity, or roll its attack or damage, from the Actions tab.
     * @this {DNDBeyondCharacterSheet5e}
     * @param {PointerEvent} event
     * @param {HTMLElement} target
     */
    static async #onActivity(event, target) {
      const { itemId, activityId } = target.closest("[data-item-id]")?.dataset ?? {};
      const item = this.actor.items.get(itemId);
      if ( !item ) return;
      const activity = activityId ? item.system.activities?.get(activityId) : null;
      if ( !activity ) return item.use({ event });
      switch ( target.dataset.roll ) {
        case "attack":
          if ( activity.rollAttack ) return activity.rollAttack({ event });
          break;
        case "damage":
          if ( activity.rollDamage ) return activity.rollDamage({ event });
          break;
      }
      return activity.use({ event });
    }

    /**
     * Open an item's own sheet from the Actions tab.
     * @this {DNDBeyondCharacterSheet5e}
     * @param {PointerEvent} event
     * @param {HTMLElement} target
     */
    static #openItem(event, target) {
      const item = this.actor.items.get(target.closest("[data-item-id]")?.dataset.itemId);
      return item?.sheet.render({ force: true });
    }

    /**
     * Tick or untick a limited-use box. Clicking a ticked box unticks it and every box after it.
     * @this {DNDBeyondCharacterSheet5e}
     * @param {PointerEvent} event
     * @param {HTMLElement} target
     */
    static #onUsePip(event, target) {
      if ( !this.isEditable ) return;
      const item = this.actor.items.get(target.closest("[data-item-id]")?.dataset.itemId);
      if ( !item ) return;
      const index = Number(target.dataset.index);
      const spent = (item.system.uses.max - item.system.uses.value);
      const newSpent = index < spent ? index : index + 1;
      return item.update({ "system.uses.spent": newSpent });
    }

    /**
     * Create a new item of the type given by the clicked button.
     * @this {DNDBeyondCharacterSheet5e}
     * @param {PointerEvent} event
     * @param {HTMLElement} target
     */
    static async #createItem(event, target) {
      if ( !this.isEditable ) return;
      const { type, level, method } = target.dataset;
      const data = {
        name: game.i18n.format("DOCUMENT.New", { type: game.i18n.localize(CONFIG.Item.typeLabels[type]) }),
        type
      };
      if ( type === "spell" ) {
        if ( level !== undefined ) data["system.level"] = Number(level) || 0;
        if ( method ) data["system.method"] = method;
      }
      return Item.implementation.create(foundry.utils.expandObject(data), { parent: this.actor, renderSheet: true });
    }

    /**
     * Create, toggle, edit or delete an active effect.
     * @this {DNDBeyondCharacterSheet5e}
     * @param {PointerEvent} event
     * @param {HTMLElement} target
     */
    static async #onEffectControl(event, target) {
      const op = target.dataset.op;
      if ( op === "create" ) {
        const type = target.dataset.effectType;
        return ActiveEffect.implementation.create({
          name: game.i18n.localize("DND5E.EFFECT.New"),
          img: "icons/svg/aura.svg",
          disabled: type === "inactive",
          duration: type === "temporary" ? { rounds: 1 } : {}
        }, { parent: this.actor, renderSheet: true });
      }
      const row = target.closest("[data-effect-id]");
      const parent = row.dataset.parentId ? this.actor.items.get(row.dataset.parentId) : this.actor;
      const effect = parent?.effects.get(row.dataset.effectId);
      if ( !effect ) return;
      switch ( op ) {
        case "toggle": return effect.update({ disabled: !effect.disabled });
        case "edit": return effect.sheet.render({ force: true });
        case "delete": return effect.deleteDialog();
      }
    }

    /**
     * Click a proficiency icon to step through proficiency levels.
     * Saving throws switch between not proficient and proficient.
     * Skills go none -> proficient -> expertise -> half -> none.
     * @this {DNDBeyondCharacterSheet5e}
     * @param {PointerEvent} event
     * @param {HTMLElement} target
     */
    static #cycleProficiency(event, target) {
      if ( !this.isEditable ) return;
      const property = target.dataset.property;
      const current = Number(foundry.utils.getProperty(this.actor._source, property) ?? 0);
      const isSave = property.endsWith(".proficient");
      const order = isSave ? [0, 1] : [0, 1, 2, 0.5];
      const next = order[(order.indexOf(current) + 1) % order.length] ?? 0;
      return this.actor.update({ [property]: next });
    }
  };
}

Hooks.once("init", () => {
  // Font Awesome icon for each proficiency level (none, half, full, expertise).
  Handlebars.registerHelper("dndbcsProficiencyIcon", value => {
    switch ( Number(value) ) {
      case 0.5: return "fas fa-adjust";
      case 1: return "fas fa-check";
      case 2: return "fas fa-check-double";
      default: return "far fa-circle";
    }
  });

  const partials = {};
  for ( const name of [
    "action-filters", "item-controls", "item-description", "item-name", "item-row", "item-uses",
    "spell-header", "spell-row", "trait-row", "container-contents"
  ] ) partials[`dndbcs.${name}`] = `${TEMPLATE_PATH}/parts/${name}.hbs`;
  for ( const tab of ["actions", "inventory", "features", "spellbook", "effects", "biography"] ) {
    partials[`dndbcs.tab-${tab}`] = `${TEMPLATE_PATH}/tabs/${tab}.hbs`;
  }
  foundry.applications.handlebars.loadTemplates(partials);

  const sheetClass = defineSheetClass();
  foundry.documents.collections.Actors.registerSheet("dnd5e", sheetClass, {
    types: ["character"],
    makeDefault: false,
    label: "DNDBCS.SheetLabel"
  });
  console.log(`${MODULE_ID} | Registered D&D Beyond character sheet`);
});
