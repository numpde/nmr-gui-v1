# syntax=docker/dockerfile:1.19
# check=skip=InvalidDefaultArgInFrom

# Minimal HTTPS CONNECT proxy for dependency fetch lanes.
# Base image args are required; Make/Compose supplies digest-pinned refs.
ARG PYTHON_IMAGE
FROM ${PYTHON_IMAGE}

RUN addgroup -S egressproxy \
  && adduser -S -D -H -u 65532 -G egressproxy egressproxy

COPY --chmod=0555 https_egress_proxy.py /usr/local/bin/https-egress-proxy

USER 65532:65532
EXPOSE 8080

ENTRYPOINT ["python3", "/usr/local/bin/https-egress-proxy"]
