This repo contains the code for [dra.gd](https://dra.gd/), a decentralised website builder.

[`create-next-app`](https://github.com/vercel/next.js/tree/canary/packages/create-next-app).

## Getting Started

First, run the server:

```bash
# dev mode
npm run dev
# live mode:
npm run build && npm run start
# static export mode
npm run build-static && npm run export
# static builder API mode
npm run builder
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

Create a file called `.env.local` that contains the following env variables:
```
MONGO_STRING=
WEB3_STORAGE_KEY=
BASE_SITE=index
```

## Dockerized Setup

This project is configured to run in a Dockerized environment using Docker Compose. This is the recommended way to run the application in production.

### Prerequisites

- [Docker](https'://docs.docker.com/get-docker/)
- [Docker Compose](https'://docs.docker.com/compose/install/)

### Configuration

1.  **Create a production environment file:**

    Create a file named `.env.production` in the root of the project. This file will contain the runtime environment variables for the application.

    ```
    MONGO_STRING=your_mongo_connection_string
    WEB3_STORAGE_KEY=your_web3_storage_key
    BASE_SITE=your_base_site
    ```

2.  **Build-time variables:**

    The `docker-compose.yml` file is configured to pass the same environment variables as build arguments. Ensure these variables are exported in your shell environment before building the container.

### One-Time Setup

Before adding a domain for the first time, you need to run the one-time setup script to generate the necessary SSL configuration files:

```bash
bash automation/init-ssl.sh
```

This will download the recommended SSL options and generate DH parameters. This step only needs to be done once.

### Running the Application

1.  **Build and run the containers:**

    ```bash
    docker-compose up -d --build
    ```

2.  **Adding a new domain:**

    To add a new domain and obtain an SSL certificate, run the `add-domain.sh` script:

    ```bash
    bash automation/add-domain.sh your-domain.com
    ```

    This will:
    -   Create a temporary Nginx configuration for the domain.
    -   Obtain an SSL certificate from Let's Encrypt using Certbot.
    -   Create the final Nginx configuration with SSL.
    -   Reload Nginx to apply the changes.
