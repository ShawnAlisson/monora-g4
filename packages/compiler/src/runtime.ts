const RUNTIME_SCRIPT = `
<script>
(function() {
  const MonoraRuntime = {
    init() {
      this.initModals();
      this.initTabs();
      this.initInteractions();
    },
    initModals() {
      document.querySelectorAll('[data-monora-modal-trigger]').forEach(trigger => {
        trigger.addEventListener('click', (e) => {
          e.preventDefault();
          const modalId = trigger.dataset.monoraModalTrigger;
          const modal = document.getElementById(modalId);
          if (modal) {
            modal.classList.add('active');
            document.body.style.overflow = 'hidden';
          }
        });
      });

      document.querySelectorAll('[data-monora-modal-close]').forEach(close => {
        close.addEventListener('click', () => {
          const modal = close.closest('.monora-modal');
          if (modal) {
            modal.classList.remove('active');
            document.body.style.overflow = '';
          }
        });
      });

      window.addEventListener('click', (e) => {
        if (e.target.classList.contains('monora-modal')) {
          e.target.classList.remove('active');
          document.body.style.overflow = '';
        }
      });
    },
    initTabs() {
      document.querySelectorAll('[data-monora-tabs-container]').forEach(container => {
        const triggers = container.querySelectorAll('[data-monora-tab-trigger]');
        const panes = container.querySelectorAll('[data-monora-tab-pane]');
        
        triggers.forEach(trigger => {
          trigger.addEventListener('click', (e) => {
            e.preventDefault();
            const target = trigger.dataset.monoraTabTrigger;
            
            triggers.forEach(t => t.classList.remove('active'));
            panes.forEach(p => p.classList.remove('active'));
            
            trigger.classList.add('active');
            const pane = container.querySelector('[data-monora-tab-pane="'+target+'"]');
            if (pane) pane.classList.add('active');
          });
        });
      });
    },
    initInteractions() {
      // Expandable sections / Accordions
      document.querySelectorAll('[data-monora-accordion-trigger]').forEach(trigger => {
        trigger.addEventListener('click', () => {
          const targetId = trigger.dataset.monoraAccordionTarget;
          const panel = document.getElementById(targetId);
          if (panel) {
            const isOpen = panel.classList.contains('open');
            // Close all others in same group
            trigger.closest('.monora-accordion').querySelectorAll('.monora-panel').forEach(p => p.classList.remove('open'));
            if (!isOpen) panel.classList.add('open');
          }
        });
      });
    }
  };

  document.addEventListener('DOMContentLoaded', () => MonoraRuntime.init());
})();
</script>
`;

export { RUNTIME_SCRIPT };
