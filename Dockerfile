FROM golang:1.23.6 AS builder
WORKDIR /src
COPY go.* ./
RUN go mod download
COPY *.go ./
COPY index.html app.js style.css ./
RUN CGO_ENABLED=0 go build -o /nq .
FROM scratch
COPY --from=builder /nq /nq
USER 65532
ENTRYPOINT ["/nq"]
