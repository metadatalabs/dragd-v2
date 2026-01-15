#!/bin/bash

# This script performs the one-time setup for the SSL certificates.

# Create all necessary directories for Docker volume mounts
echo "Creating directories for Nginx and Certbot..."
mkdir -p ./nginx-conf
mkdir -p ./certbot/conf
mkdir -p ./certbot/www

# Download recommended SSL options if they don't exist
if [ ! -f "./certbot/conf/options-ssl-nginx.conf" ]; then
  echo "Downloading recommended SSL options..."
  curl -sS https://raw.githubusercontent.com/certbot/certbot/master/certbot-nginx/certbot_nginx/_internal/tls_configs/options-ssl-nginx.conf > "./certbot/conf/options-ssl-nginx.conf"
fi

# Generate DH parameters if they don't exist
if [ ! -f "./certbot/conf/ssl-dhparams.pem" ]; then
  echo "Generating DH parameters (this may take a few minutes)..."
  openssl dhparam -out ./certbot/conf/ssl-dhparams.pem 2048
fi

echo "SSL one-time setup complete."
