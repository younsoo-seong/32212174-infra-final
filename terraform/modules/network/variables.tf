variable "shared_network_id" {
  type        = string
  description = "Existing Solid Cloud Shared Network UUID"
}

variable "network_cidr" {
  type        = string
  description = "Internal network CIDR for tier isolation rules"
}

variable "admin_cidr" {
  type        = string
  description = "Single /32 CIDR allowed for SSH (22) and observability UIs (3000, 9090)"
}
