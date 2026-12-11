#!/usr/bin/env bash
# Liga o envio de emails do site (formulário de contactos e simulador do apoio elétrico).
# Pode ser corrido de novo, por exemplo para mudar a palavra-passe.
#
#   PROJECT_ID=o-meu-projeto ./deploy/email-setup.sh
#
# Pede a palavra-passe da caixa de correio sem a mostrar no ecrã e guarda-a no Secret Manager
# (zonaauto-smtp-password). A palavra-passe nunca fica no código nem nas variáveis do serviço.
set -euo pipefail

PROJECT_ID="${PROJECT_ID:?Defina PROJECT_ID}"
REGION="${REGION:-europe-west1}"
SERVICE="${SERVICE:-zonaauto}"
SMTP_HOST="${SMTP_HOST:-smtp-pt.securemail.pro}"
SMTP_PORT="${SMTP_PORT:-465}"
SMTP_USER="${SMTP_USER:-geral@zonaauto.pt}"
MAIL_TO="${MAIL_TO:-$SMTP_USER}"
SECRET="${SECRET:-zonaauto-smtp-password}"
RUNTIME_SA="zonaauto-site@${PROJECT_ID}.iam.gserviceaccount.com"

gcloud config set project "$PROJECT_ID" >/dev/null

read -r -s -p "Palavra-passe do email ${SMTP_USER}: " SMTP_PASS; echo
[ -n "$SMTP_PASS" ] || { echo "Palavra-passe vazia. Nada foi mudado."; exit 1; }

if gcloud secrets describe "$SECRET" >/dev/null 2>&1; then
  printf '%s' "$SMTP_PASS" | gcloud secrets versions add "$SECRET" --data-file=- >/dev/null
else
  printf '%s' "$SMTP_PASS" | gcloud secrets create "$SECRET" --replication-policy=automatic --data-file=- >/dev/null
fi
unset SMTP_PASS
gcloud secrets add-iam-policy-binding "$SECRET" \
  --member="serviceAccount:$RUNTIME_SA" --role="roles/secretmanager.secretAccessor" >/dev/null

gcloud run services update "$SERVICE" --region "$REGION" \
  --update-env-vars "SMTP_HOST=${SMTP_HOST},SMTP_PORT=${SMTP_PORT},SMTP_USER=${SMTP_USER},MAIL_TO=${MAIL_TO}" \
  --update-secrets "SMTP_PASS=${SECRET}:latest" --quiet
echo "Pronto. Testa o formulário em https://zonaauto.pt/contactos/"
