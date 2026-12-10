locals {
  # Shared Network environment: attach instances directly to var.shared_network_id
  # and enforce tier isolation via host-level UFW policies per node.
  tier_firewall_policy = {
    edge_public_ports = [80, 443]
    admin_only_ports  = [22, 3000, 9090]
    web_ports         = [80, 8000, 9100]
    data_ports        = [3306, 6379, 9000, 9090, 3000, 9100]
    admin_cidr        = var.admin_cidr
    internal_cidr     = var.network_cidr
  }
}
