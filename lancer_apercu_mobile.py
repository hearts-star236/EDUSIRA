"""Lance temporairement EDUSIRA sur le réseau Wi-Fi local pour tester un téléphone.

Ce lanceur importe le serveur existant sans modifier serveur.py, la base de données
ni les secrets. À utiliser uniquement sur un réseau privé et de confiance.
"""
from serveur import app

if __name__ == "__main__":
    print("\n====================================")
    print("  EDUSIRA — aperçu téléphone")
    print("  Depuis ce PC : http://127.0.0.1:5000")
    print("  Depuis le téléphone : http://ADRESSE-IPv4-DU-PC:5000")
    print("  PC et téléphone doivent être sur le même Wi-Fi.")
    print("  Pour arrêter : Ctrl + C")
    print("  Réseau local uniquement — ne pas utiliser sur un Wi-Fi public.")
    print("====================================\n")
    app.run(host="0.0.0.0", port=5000, debug=False)
