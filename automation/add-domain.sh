#!/bin/bash

# this script provisions a new Certbot certificate for a given domain name.

# get first argument (domain name)
DOMAIN=$1

# return error if no domain name is provided
if [ -z "$DOMAIN" ]
then
    echo "Error: No domain name provided"
    exit 1
fi

# create nginx config file for challenge
echo "server {
    listen 80;
    server_name $DOMAIN;
    location /.well-known/acme-challenge/ {
        root /var/www/certbot;
    }
}" > ./nginx-conf/$DOMAIN.conf

# reload nginx
docker-compose exec nginx nginx -s reload

# provision certificate for new domain
docker-compose run --rm certbot certonly --webroot --webroot-path /var/www/certbot -d $DOMAIN

# remove temporary nginx config
rm ./nginx-conf/$DOMAIN.conf

# create final nginx config
echo "server {
    listen 80;
    server_name $DOMAIN;
    location / {
        return 301 https://\$host\$request_uri;
    }
}

server {
    listen 443 ssl;
    server_name $DOMAIN;

    ssl_certificate /etc/letsencrypt/live/$DOMAIN/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/$DOMAIN/privkey.pem;

    include /etc/letsencrypt/options-ssl-nginx.conf;
    ssl_dhparam /etc/letsencrypt/ssl-dhparams.pem;

    location / {
        proxy_pass http://web:3000;
        proxy_set_header Host \$host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto \$scheme;
    }
}" > ./nginx-conf/$DOMAIN.conf

# reload nginx
docker-compose exec nginx nginx -s reload

