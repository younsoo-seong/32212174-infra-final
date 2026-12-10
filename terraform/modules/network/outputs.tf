output "network_id" {
  description = "Existing Solid Cloud Shared Network UUID"
  value       = var.shared_network_id
}

output "network_cidr" {
  description = "Internal network CIDR for host firewall tier rules"
  value       = var.network_cidr
}

output "tier_firewall_policy" {
  description = "Tier firewall policy summary applied across Shared Network nodes"
  value       = local.tier_firewall_policy
}
