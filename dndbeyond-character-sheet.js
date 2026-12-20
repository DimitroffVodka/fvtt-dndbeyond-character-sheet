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
        dndbcsCycleProficiency: DNDBeyondCharacterSheet5e.#cycleProficiency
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

    /** @override */
    _renderModeToggle() {}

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
        restTypes: CONFIG.DND5E.restTypes
      };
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

  foundry.applications.handlebars.loadTemplates({
    "dndbcs.trait-row": `${TEMPLATE_PATH}/parts/trait-row.hbs`
  });

  const sheetClass = defineSheetClass();
  foundry.documents.collections.Actors.registerSheet("dnd5e", sheetClass, {
    types: ["character"],
    makeDefault: false,
    label: "DNDBCS.SheetLabel"
  });
  console.log(`${MODULE_ID} | Registered D&D Beyond character sheet`);
});
