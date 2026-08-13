export function DeveloperDocsPanel() {
  return (
    <section className="form-panel" aria-labelledby="developer-docs-title">
      <h2 id="developer-docs-title">Public API v1 e SDK</h2>
      <p className="section-help">
        Autentique com Client Credentials. Tenant e scopes sao derivados da Service Account;
        nunca envie tenantId para decidir autorizacao.
      </p>
      <h3>Obter token</h3>
      <pre className="developer-code"><code>{`curl -X POST https://api.solis.example/v1/m2m/token \\\n+  -H "content-type: application/json" \\\n+  -d '{"grant_type":"client_credentials","client_id":"...","client_secret":"..."}'`}</code></pre>
      <h3>Consultar estacoes</h3>
      <pre className="developer-code"><code>{`curl https://api.solis.example/v1/public/stations?limit=25 \\\n+  -H "authorization: Bearer $ACCESS_TOKEN"`}</code></pre>
      <h3>Comando idempotente</h3>
      <pre className="developer-code"><code>{`curl -X POST https://api.solis.example/v1/public/remote-commands \\\n+  -H "authorization: Bearer $ACCESS_TOKEN" \\\n+  -H "idempotency-key: seu-identificador-unico" \\\n+  -H "content-type: application/json" \\\n+  -d '{"type":"REMOTE_STOP","chargingSessionId":"...","reason":"Solicitado pela integracao"}'`}</code></pre>
      <p>
        <strong>OpenAPI:</strong>{' '}
        <a href="/docs" rel="noreferrer" target="_blank">Swagger interativo</a>
        {' '}· <strong>SDK:</strong> pacote <code>@solis/sdk</code>.
      </p>
    </section>
  );
}
