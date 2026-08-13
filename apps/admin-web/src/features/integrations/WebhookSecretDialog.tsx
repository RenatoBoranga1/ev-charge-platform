import type { CreatedWebhookSecret } from '@solis/admin-contracts';
import { useEffect, useRef, useState } from 'react';

export function WebhookSecretDialog({
  created,
  onClose,
}: {
  created: CreatedWebhookSecret;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    dialog.current?.showModal();
  }, []);

  async function copy(): Promise<void> {
    await navigator.clipboard.writeText(created.secret);
    setCopied(true);
  }

  return (
    <dialog className="dialog" onCancel={onClose} onClose={onClose} ref={dialog}>
      <h2>Secret do webhook</h2>
      <p className="secret-warning" role="alert">
        Copie agora. Por seguranca, este secret nunca sera exibido novamente.
      </p>
      <label>
        Endpoint
        <code className="secret-value">{created.endpoint.url}</code>
      </label>
      <label>
        Signing secret
        <code className="secret-value">{created.secret}</code>
      </label>
      <div className="dialog-actions">
        <button className="button button-quiet" onClick={() => void copy()} type="button">
          {copied ? 'Copiado' : 'Copiar secret'}
        </button>
        <button className="button button-primary" onClick={onClose} type="button">
          Concluir
        </button>
      </div>
    </dialog>
  );
}
