#!/bin/bash

# EnergyOS Vercel Environment Variables Setup Script
# This script sets up all environment variables using the Vercel CLI
# Usage: ./setup-vercel-env.sh [--token TOKEN]
#
# SECURITY: secrets are NEVER hard-coded here. Export them in your shell
# (or source your local .env.local) before running:
#   export CLOUDINARY_API_SECRET="..."
#   export DATABASE_URL="postgresql://..."
#   export RESEND_API_KEY="..."
# Non-secret values (Firebase public config, URLs) may stay as literals.

set -e  # Exit on any error

# Parse command line arguments
TOKEN=""
while [[ $# -gt 0 ]]; do
    case $1 in
        --token)
            TOKEN="$2"
            shift 2
            ;;
        *)
            echo "Unknown option: $1"
            echo "Usage: $0 [--token TOKEN]"
            exit 1
            ;;
    esac
done

echo "🚀 Setting up Vercel environment variables for EnergyOS..."
echo ""

# Check if Vercel CLI is installed
if ! command -v vercel &> /dev/null && ! npx vercel --version &> /dev/null; then
    echo "❌ Vercel CLI is not installed. Please install it first:"
    echo "   npm install -g vercel"
    exit 1
fi

# Use npx vercel if vercel is not globally installed
VERCEL_CMD="vercel"
if ! command -v vercel &> /dev/null; then
    VERCEL_CMD="npx vercel"
fi

# Add token flag if provided
TOKEN_FLAG=""
if [ -n "$TOKEN" ]; then
    TOKEN_FLAG="--token $TOKEN"
    echo "🔑 Using provided authentication token"
fi

# Function to add environment variable
add_env_var() {
    local var_name=$1
    local var_value=$2
    local environments=$3

    if [ -z "$var_value" ]; then
        echo "⚠️  Skipping $var_name — value not provided (env var or argument empty)."
        return 0
    fi

    echo "Adding $var_name..."
    echo "$var_value" | $VERCEL_CMD env add "$var_name" "$environments" $TOKEN_FLAG --yes
    echo "✅ $var_name added successfully"
}

echo "📋 Adding Firebase Configuration..."
add_env_var "NEXT_PUBLIC_FIREBASE_API_KEY" "${NEXT_PUBLIC_FIREBASE_API_KEY:-}" "production,preview,development"
add_env_var "NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN" "${NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN:-energyos-bb7fd.firebaseapp.com}" "production,preview,development"
add_env_var "NEXT_PUBLIC_FIREBASE_PROJECT_ID" "${NEXT_PUBLIC_FIREBASE_PROJECT_ID:-energyos-bb7fd}" "production,preview,development"
add_env_var "NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET" "${NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET:-energyos-bb7fd.firebasestorage.app}" "production,preview,development"
add_env_var "NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID" "${NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID:-715680979332}" "production,preview,development"
add_env_var "NEXT_PUBLIC_FIREBASE_APP_ID" "${NEXT_PUBLIC_FIREBASE_APP_ID:-}" "production,preview,development"
add_env_var "NEXT_PUBLIC_FIREBASE_MEASUREMENT_ID" "${NEXT_PUBLIC_FIREBASE_MEASUREMENT_ID:-G-RJS07J2D7D}" "production,preview,development"

echo ""
echo "📋 Adding Cloudinary Configuration..."
add_env_var "NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME" "${NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME:-dch7w7ncj}" "production,preview,development"
add_env_var "CLOUDINARY_API_KEY" "${CLOUDINARY_API_KEY:-}" "production,preview,development"
add_env_var "CLOUDINARY_API_SECRET" "${CLOUDINARY_API_SECRET:-}" "production,preview,development"
add_env_var "NEXT_PUBLIC_CLOUDINARY_UPLOAD_PRESET" "${NEXT_PUBLIC_CLOUDINARY_UPLOAD_PRESET:-energy_pfp}" "production,preview,development"

echo ""
echo "📋 Adding Resend Configuration..."
add_env_var "RESEND_API_KEY" "${RESEND_API_KEY:-}" "production,preview,development"
add_env_var "RESEND_FROM_EMAIL" "${RESEND_FROM_EMAIL:-noreply@yourdomain.com}" "production,preview,development"

echo ""
echo "📋 Adding Database Configuration..."
add_env_var "DATABASE_URL" "${DATABASE_URL:-}" "production,preview,development"
add_env_var "DATABASE_SSL_STRICT" "${DATABASE_SSL_STRICT:-true}" "production,preview,development"

echo ""
echo "📋 Adding Application Configuration..."
add_env_var "NEXT_PUBLIC_APP_URL" "${NEXT_PUBLIC_APP_URL:-https://your-app.vercel.app}" "production,preview,development"
add_env_var "NODE_ENV" "development" "production,preview,development"

echo ""
echo "✅ Done! Review the output above for skipped variables."
echo ""
echo "📌 Next steps:"
echo "   1. Run 'vercel env pull .env.local' to pull the variables locally"
echo "   2. Deploy with 'vercel --prod' to apply changes"
echo ""
echo "⚠️  Security Notes:"
echo "   - Secrets come from your environment only — never commit them"
echo "   - Rotate any credential that was previously committed to git"
echo "   - DATABASE_URL contains credentials - keep it secure"
echo ""
echo "💡 Usage examples:"
echo "   set -a && source .env.local && set +a && ./setup-vercel-env.sh"
echo "   ./setup-vercel-env.sh --token YOUR_TOKEN      # Using token"
