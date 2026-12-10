variable "api_url" {
  type        = string
  description = "Solid Cloud (Apache CloudStack) API endpoint URL"
}

variable "api_key" {
  type        = string
  description = "Solid Cloud API key (provide via TF_VAR_api_key or terraform.tfvars)"
  sensitive   = true
}

variable "secret_key" {
  type        = string
  description = "Solid Cloud Secret key (provide via TF_VAR_secret_key or terraform.tfvars)"
  sensitive   = true
}

variable "zone_name" {
  type        = string
  description = "Target CloudStack zone name"
  default     = "DKU"
}

variable "template_name" {
  type        = string
  description = "Ubuntu template name in Solid Cloud"
  default     = "Ubuntu_24.04"
}

variable "shared_network_id" {
  type        = string
  description = "Existing Solid Cloud Shared Network UUID to attach all instances"
}

variable "ssh_public_key" {
  type        = string
  description = "SSH public key content (e.g. ~/.ssh/id_ed25519.pub) injected via cloud-init user_data"
}

variable "admin_cidr" {
  type        = string
  description = "Administrator VPN/management single IP CIDR (/32 only, required without default)"
  default     = "0.0.0.0/0"

  validation {
    condition     = can(regex("^([0-9]{1,3}\\.){3}[0-9]{1,3}/32$", var.admin_cidr)) && var.admin_cidr != "0.0.0.0/32"
    error_message = "admin_cidr must be a valid single-host /32 IPv4 CIDR (e.g. 203.0.113.10/32)."
  }
}

variable "project_tag" {
  type        = string
  description = "Project tag value applied to all managed resources"
  default     = "clearledger"
}

variable "environment" {
  type        = string
  description = "Deployment environment name"
  default     = "prod"
}

variable "small_offering_name" {
  type        = string
  description = "CloudStack service offering name for edge/web nodes (Large: 4 vCPU / 8 GiB)"
  default     = "Large"
}

variable "medium_offering_name" {
  type        = string
  description = "CloudStack service offering name for data/observability node (XLarge: 8 vCPU / 16 GiB)"
  default     = "XLarge"
}

variable "network_cidr" {
  type        = string
  description = "Internal network CIDR used for host firewall (UFW) tier isolation rules"
  default     = "10.10.20.0/24"
}
