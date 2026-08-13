# Service Accounts e credenciais M2M

## Criar uma integração

No portal administrativo, abra **Integrações** e crie uma Service Account com nome, descrição e o menor conjunto de scopes necessário. O tenant vem da sessão administrativa atual e não pode ser escolhido no formulário.

Depois, selecione **Nova credencial**. O portal apresenta `clientId` e `clientSecret` uma única vez. Copie-os imediatamente para um cofre de segredos; não envie por e-mail ou chat. Ao fechar o modal, o secret é removido do estado local e não pode ser recuperado. Se for perdido, rotacione a credencial.

## Obter token

Envie JSON para `POST /v1/m2m/token`:

```json
{
  "grant_type": "client_credentials",
  "client_id": "solis_client_...",
  "client_secret": "solis_secret_...",
  "scope": "stations:read"
}
```

`scope` é opcional e somente pode estreitar os scopes atribuídos. O token retornado é curto, tenant-scoped e deve ser mantido em memória pelo cliente.

## Rotacionar sem indisponibilidade

1. selecione uma credencial ativa;
2. escolha **Rotacionar**;
3. deixe a anterior ativa durante a implantação ou marque **Revogar anterior** para corte imediato;
4. configure o novo secret no consumidor e valide a autenticação;
5. revogue a credencial anterior assim que a transição terminar.

## Revogação e desativação

- revogar uma credencial bloqueia novos tokens e chamadas com tokens já emitidos;
- desativar a Service Account preserva o cadastro e permite reativação;
- revogar a Service Account é permanente, exige motivo e revoga todas as credenciais ativas;
- remova scopes que não sejam mais necessários; a alteração vale imediatamente.

Todas as operações são tenant-scoped, versionadas e auditadas sem secrets ou hashes.
