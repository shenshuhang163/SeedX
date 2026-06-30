#!/bin/bash

set -euo pipefail

START_TIME=$(date +%s)

MODE=${mode:-lab}
REMOTE_USER=${REMOTE_USER:-root}
REMOTE_DOC_PATH=${REMOTE_DOC_PATH:-/opt/seedx/docs/frontend/前端接口文档.md}
LOCAL_DOC_PATH=${LOCAL_DOC_PATH:-docs/前端接口文档.md}
DEPLOY_ENV_FILE=${DEPLOY_ENV_FILE:-apps/seedx/.env.deploy}

GREEN='\033[0;32m'
BLUE='\033[0;34m'
RED='\033[0;31m'
NC='\033[0m'

log_info() {
    echo -e "${BLUE}[INFO] $1${NC}"
}

log_success() {
    echo -e "${GREEN}[SUCCESS] $1${NC}"
}

log_error() {
    echo -e "${RED}[ERROR] $1${NC}"
}

cleanup() {
    if [ -n "${TEMP_KEY_FILE:-}" ]; then
        rm -f "$TEMP_KEY_FILE"
    fi
}

trap cleanup EXIT

if [ -f "$DEPLOY_ENV_FILE" ]; then
    source "$DEPLOY_ENV_FILE"
fi

if [ "$MODE" = "lab" ]; then
    REMOTE_HOST=${REMOTE_HOST:-${LAB_HOST:-}}
    PRIVATE_KEY=${PRIVATE_KEY:-${LAB_PRIVATE_KEY:-}}
elif [ "$MODE" = "production" ]; then
    REMOTE_HOST=${REMOTE_HOST:-${PRODUCTION_HOST:-}}
    PRIVATE_KEY=${PRIVATE_KEY:-${PRODUCTION_PRIVATE_KEY:-}}
else
    log_error "UNKNOWN MODE: $MODE"
    exit 1
fi

if [ -z "${REMOTE_HOST:-}" ]; then
    log_error "REMOTE_HOST is not set for environment: $MODE"
    exit 1
fi

SSH_OPTIONS=(-o StrictHostKeyChecking=accept-new)

if [ -n "${SSH_KEY_PATH:-}" ]; then
    SSH_OPTIONS+=(-i "$SSH_KEY_PATH")
elif [ -n "${PRIVATE_KEY:-}" ]; then
    TEMP_KEY_FILE=$(mktemp)
    echo "$PRIVATE_KEY" > "$TEMP_KEY_FILE"
    chmod 600 "$TEMP_KEY_FILE"
    SSH_OPTIONS+=(-i "$TEMP_KEY_FILE")
else
    log_error "PRIVATE_KEY or SSH_KEY_PATH is required for environment: $MODE"
    exit 1
fi

mkdir -p "$(dirname "$LOCAL_DOC_PATH")"

log_info "pulling $REMOTE_HOST:$REMOTE_DOC_PATH ..."
scp "${SSH_OPTIONS[@]}" "$REMOTE_USER@$REMOTE_HOST:$REMOTE_DOC_PATH" "$LOCAL_DOC_PATH"

END_TIME=$(date +%s)
DURATION=$((END_TIME - START_TIME))
PULL_TIME=$(date '+%Y-%m-%d %H:%M:%S')

log_success "pulled doc: $LOCAL_DOC_PATH"
log_success "pull mode: $MODE"
log_success "pulled time: $PULL_TIME"
log_success "pulled duration: ${DURATION} seconds"
