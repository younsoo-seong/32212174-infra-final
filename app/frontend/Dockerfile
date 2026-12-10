FROM nginx:1.27-alpine AS builder

WORKDIR /src
COPY public/ /src/public/
COPY nginx-main.conf /src/nginx-main.conf
COPY nginx.conf /src/nginx.conf


FROM nginx:1.27-alpine

RUN apk update \
    && apk upgrade --no-cache \
    && rm -rf /var/cache/apk/*

RUN addgroup -g 10001 -S appgroup \
    && adduser -u 10001 -S -G appgroup -h /home/appuser -s /sbin/nologin appuser \
    && mkdir -p /home/appuser /usr/share/nginx/html /var/cache/nginx /var/log/nginx /etc/nginx/conf.d \
    && chown -R 10001:10001 /home/appuser /usr/share/nginx/html /var/cache/nginx /var/log/nginx /etc/nginx/conf.d

COPY --from=builder --chown=10001:10001 /src/public/ /usr/share/nginx/html/
COPY --from=builder --chown=10001:10001 /src/nginx-main.conf /etc/nginx/nginx.conf
COPY --from=builder --chown=10001:10001 /src/nginx.conf /etc/nginx/conf.d/default.conf

USER 10001

EXPOSE 8080

HEALTHCHECK --interval=30s --timeout=5s --start-period=5s --retries=3 \
    CMD ["wget", "-q", "-O", "/dev/null", "http://127.0.0.1:8080/nginx-health"]

CMD ["nginx", "-g", "daemon off;"]
