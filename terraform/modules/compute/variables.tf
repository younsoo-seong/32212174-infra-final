variable "project_tag" {
  type        = string
  description = "Project identifier tag"
}

variable "environment" {
  type        = string
  description = "Environment identifier"
}

variable "zone_id" {
  type        = string
  description = "CloudStack zone ID"
}

variable "template_id" {
  type        = string
  description = "Ubuntu 24.04 template ID"
}

variable "network_id" {
  type        = string
  description = "Existing Solid Cloud Shared Network UUID"
}

variable "network_cidr" {
  type        = string
  description = "Internal network CIDR for host firewall rules"
}

variable "admin_cidr" {
  type        = string
  description = "Single /32 admin VPN CIDR"
}

variable "ssh_public_key" {
  type        = string
  description = "SSH public key injected via cloud-init user_data"
}

variable "small_offering_name" {
  type        = string
  description = "Service offering name for edge/web instances (Large: 4 vCPU / 8 GiB)"
}

variable "medium_offering_name" {
  type        = string
  description = "Service offering name for data/observability instance (XLarge: 8 vCPU / 16 GiB)"
}

variable "common_tags" {
  type        = map(string)
  description = "Common tags applied to compute instances"
}
